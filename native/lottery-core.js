/* 统侨科工作台 · 选号核心算法（纯函数，可在 Node 下单测）
 * 双彩配置：大乐透 前区1-35选5 / 后区1-12选2；双色球 红1-33选6 / 蓝1-16选1
 * 统计：频次 / 当前遗漏 / 近期热度 / 区间分布
 * 推荐策略：hot 热号 / cold 冷号回补 / balanced 均衡 / random 机选 / bazi 命理
 * 八字：四柱干支→五行计数→喜用(补弱抑强)→尾数五行弱加权。民俗娱乐，非科学预测。
 */
(function (global) {
  'use strict';

  var CONFIG = {
    dlt: { name: '大乐透', frontMax: 35, frontPick: 5, backMax: 12, backPick: 2,
           frontZones: [[1, 7], [8, 14], [15, 21], [22, 28], [29, 35]], backZones: [[1, 6], [7, 12]] },
    ssq: { name: '双色球', frontMax: 33, frontPick: 6, backMax: 16, backPick: 1,
           frontZones: [[1, 6], [7, 12], [13, 18], [19, 24], [25, 30], [31, 33]], backZones: [[1, 8], [9, 16]] }
  };

  var GAN = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
  var ZHI = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
  var GAN_WX = { 甲: '木', 乙: '木', 丙: '火', 丁: '火', 戊: '土', 己: '土', 庚: '金', 辛: '金', 壬: '水', 癸: '水' };
  var ZHI_WX = { 子: '水', 丑: '土', 寅: '木', 卯: '木', 辰: '土', 巳: '火', 午: '火', 未: '土', 申: '金', 酉: '金', 戌: '土', 亥: '水' };
  var WX = ['木', '火', '土', '金', '水'];
  // 尾数五行（河图数）：1/6水 2/7火 3/8木 4/9金 5/0土
  function tailWx(n) { return ({ 1: '水', 6: '水', 2: '火', 7: '火', 3: '木', 8: '木', 4: '金', 9: '金', 5: '土', 0: '土' })[n % 10]; }

  function jdn(y, m, d) {
    var a = Math.floor((14 - m) / 12), y2 = y + 4800 - a, m2 = m + 12 * a - 3;
    return d + Math.floor((153 * m2 + 2) / 5) + 365 * y2 + Math.floor(y2 / 4) - Math.floor(y2 / 100) + Math.floor(y2 / 400) - 32045;
  }

  /** 八字：传公历 y,m,d,h。返回四柱干支、五行计数、喜用五行。民俗娱乐算法。 */
  function bazi(y, m, d, h) {
    y = +y; m = +m; d = +d; h = +h;
    if (!(y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 && h >= 0 && h <= 23)) return null;
    // 年柱：立春(2/4)为界
    var ny = (m < 2 || (m === 2 && d < 4)) ? y - 1 : y;
    var yearG = GAN[((ny - 4) % 10 + 10) % 10], yearZ = ZHI[((ny - 4) % 12 + 12) % 12];
    // 月柱：节气简化为每月 5 日分界；月支 寅(2)起正月
    var mm = (d < 5) ? m - 1 : m; if (mm < 1) mm = 12;
    var monthZ = ZHI[(mm + 1) % 12];
    var yearGIdx = GAN.indexOf(yearG); // 年上起月：甲己丙寅(月干索引2)
    var monthG = GAN[((yearGIdx % 5) * 2 + 2 + (mm - 1)) % 10];
    // 日柱：2000-01-07 甲子日锚点
    var idx = ((jdn(y, m, d) - 2451551) % 60 + 60) % 60;
    var dayG = GAN[idx % 10], dayZ = ZHI[idx % 12];
    // 时柱：23-1子时；日上起时：甲己甲子(时干=日干索引起)
    var hourZ = ZHI[Math.floor((h + 1) / 2) % 12];
    var dayGIdx = GAN.indexOf(dayG);
    var hourG = GAN[(dayGIdx % 5 * 2 + Math.floor((h + 1) / 2)) % 10];
    var pillars = [
      { g: yearG, z: yearZ }, { g: monthG, z: monthZ },
      { g: dayG, z: dayZ }, { g: hourG, z: hourZ }
    ];
    var count = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
    pillars.forEach(function (p) { count[GAN_WX[p.g]]++; count[ZHI_WX[p.z]]++; });
    var min = Math.min.apply(null, WX.map(function (w) { return count[w]; }));
    var max = Math.max.apply(null, WX.map(function (w) { return count[w]; }));
    // 喜用：最弱的两行为喜（补弱）；最旺的一行为忌（抑强）
    var favor = WX.filter(function (w) { return count[w] === min; });
    var avoid = WX.filter(function (w) { return count[w] === max && max > min; });
    return { pillars: pillars, count: count, favor: favor, avoid: avoid,
             dayMaster: dayG, dayWx: GAN_WX[dayG] };
  }

  /** 统计：rows 为本年度开奖记录 [{issue,date,front[],back[]}] */
  function stats(kind, rows) {
    var cfg = CONFIG[kind]; if (!cfg) return null;
    rows = rows || [];
    var frontFreq = [], backFreq = [], i;
    for (i = 1; i <= cfg.frontMax; i++) frontFreq[i] = 0;
    for (i = 1; i <= cfg.backMax; i++) backFreq[i] = 0;
    var frontLast = [], backLast = [];
    var recent = rows.slice(-10);
    rows.forEach(function (r, ri) {
      r.front.forEach(function (n) { frontFreq[n]++; frontLast[n] = ri; });
      r.back.forEach(function (n) { backFreq[n]++; backLast[n] = ri; });
    });
    var total = rows.length;
    var frontStat = [], backStat = [];
    for (i = 1; i <= cfg.frontMax; i++) {
      frontStat.push({ n: i, freq: frontFreq[i], missing: frontLast[i] == null ? total : total - 1 - frontLast[i],
                       hot10: recent.reduce(function (a, r) { return a + (r.front.indexOf(i) >= 0 ? 1 : 0); }, 0) });
    }
    for (i = 1; i <= cfg.backMax; i++) {
      backStat.push({ n: i, freq: backFreq[i], missing: backLast[i] == null ? total : total - 1 - backLast[i],
                      hot10: recent.reduce(function (a, r) { return a + (r.back.indexOf(i) >= 0 ? 1 : 0); }, 0) });
    }
    return { kind: kind, total: total, front: frontStat, back: backStat,
             frontMaxFreq: Math.max.apply(null, frontStat.map(function (x) { return x.freq; })),
             backMaxFreq: Math.max.apply(null, backStat.map(function (x) { return x.freq; })) };
  }

  function weightedPick(pool, weights, count) {
    var picked = [], avail = pool.slice(), w = weights.slice();
    while (picked.length < count && avail.length) {
      var sum = w.reduce(function (a, b) { return a + Math.max(0, b); }, 0);
      if (sum <= 0) { // 权重全 0 则等概率
        var k = Math.floor(Math.random() * avail.length);
        picked.push(avail[k]); avail.splice(k, 1); w.splice(k, 1); continue;
      }
      var r = Math.random() * sum, acc = 0, idx = 0;
      for (; idx < w.length; idx++) { acc += Math.max(0, w[idx]); if (r <= acc) break; }
      if (idx >= avail.length) idx = avail.length - 1;
      picked.push(avail[idx]); avail.splice(idx, 1); w.splice(idx, 1);
    }
    return picked.sort(function (a, b) { return a - b; });
  }

  /** 生成某一区间的权重。strategy: hot/cold/balanced/random/bazi；fx 为八字喜用（可选） */
  function weightsFor(list, maxFreq, poolMax, strategy, fx) {
    return list.map(function (x) {
      var base;
      if (strategy === 'random') base = 1;
      else if (strategy === 'hot') base = 1 + x.freq / (maxFreq || 1) * 3 + x.hot10 * 0.35;
      else if (strategy === 'cold') base = 1 + x.missing / (poolMax * 0.35) * 2.5;
      else base = 1 + x.freq / (maxFreq || 1) * 1.4 + x.hot10 * 0.2 + x.missing / (poolMax * 0.4) * 1.2;
      if (fx && fx.favor.length) {
        var w = tailWx(x.n);
        if (fx.favor.indexOf(w) >= 0) base *= 1.35;       // 喜用弱加成
        if (fx.avoid && fx.avoid.indexOf(w) >= 0) base *= 0.8; // 忌神轻微抑制
      }
      // 号码越大基础分布略低（真实开奖近似均匀，这里只做极轻微平滑）
      return base;
    });
  }

  /** 主推荐入口。opts: {strategy, bazi} */
  function recommend(kind, rows, opts) {
    var cfg = CONFIG[kind], st = stats(kind, rows);
    if (!cfg || !st) return null;
    opts = opts || {};
    var strategy = opts.strategy || 'balanced';
    var fx = (strategy === 'bazi' && opts.bazi) ? opts.bazi : null;
    var front = [], back = [];
    if (strategy === 'random') {
      front = sample(range(1, cfg.frontMax), cfg.frontPick);
      back = sample(range(1, cfg.backMax), cfg.backPick);
    } else {
      // 区间配额：尽量按区间数均分，避免全挤在一段
      front = zonePick(st.front, cfg.frontZones, cfg.frontPick, st.frontMaxFreq, cfg.frontMax, strategy, fx);
      back = zonePick(st.back, cfg.backZones, cfg.backPick, st.backMaxFreq, cfg.backMax, strategy, fx);
    }
    return { front: front, back: back, strategy: strategy, kind: kind,
             withBazi: !!fx, generated: Date.now() };
  }

  function range(a, b) { var r = []; for (var i = a; i <= b; i++) r.push(i); return r; }
  function sample(arr, n) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a.slice(0, n).sort(function (x, y) { return x - y; });
  }
  function zonePick(list, zones, count, maxFreq, poolMax, strategy, fx) {
    var chosen = [];
    // 每个区间至少照顾一个（区间数不超过要选个数时）
    if (zones.length <= count) {
      zones.forEach(function (z) {
        var pool = list.filter(function (x) { return x.n >= z[0] && x.n <= z[1] && chosen.indexOf(x.n) < 0; });
        var w = weightsFor(pool, maxFreq, poolMax, strategy, fx);
        var one = weightedPick(pool.map(function (x) { return x.n; }), w, 1);
        if (one.length) chosen.push(one[0]);
      });
    }
    // 剩余名额：全局加权，已选中的排除
    var rest = count - chosen.length;
    if (rest > 0) {
      var pool = list.filter(function (x) { return chosen.indexOf(x.n) < 0; });
      var w = weightsFor(pool, maxFreq, poolMax, strategy, fx);
      var more = weightedPick(pool.map(function (x) { return x.n; }), w, rest);
      chosen = chosen.concat(more);
    }
    // 兜底补足（极端情况）
    if (chosen.length < count) {
      var all = range(1, poolMax).filter(function (n) { return chosen.indexOf(n) < 0; });
      chosen = chosen.concat(sample(all, count - chosen.length));
    }
    return chosen.sort(function (a, b) { return a - b; });
  }

  var api = {
    CONFIG: CONFIG, WX: WX, GAN: GAN, ZHI: ZHI, tailWx: tailWx,
    bazi: bazi, stats: stats, recommend: recommend, weightedPick: weightedPick,
    range: range, sample: sample
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.TQLotteryCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
