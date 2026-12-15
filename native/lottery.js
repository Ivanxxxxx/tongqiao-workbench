/* 统侨科工作台 · 大乐透 / 双色球 选号工具 v51
 * 数据：预置 lottery/{dlt,ssq}.json（按年），服务端可用时可一键更新当年数据。
 * 展示：今年开奖号码分布（频次条形）、当前遗漏、冷热号、区间统计、历史开奖。
 * 推荐：热号/冷号回补/均衡/机选/命理(八字喜用弱加权)，一键生成，可复制。
 * 声明：彩票开奖为独立随机事件，本工具为数据整理与娱乐参考，不构成任何中奖承诺。
 */
(function () {
  'use strict';
  var root = null, toast = null, C = window.TQLotteryCore;
  var DATA = { dlt: null, ssq: null }, kind = 'dlt', year = '', strategy = 'balanced';
  var records = [], st = null, results = [], baziInfo = null, busy = false;

  function $(s) { return root.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(root.querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function status(m) { var s = $('#ltStatus'); if (s) s.textContent = m; }
  function ball(n, type) { return '<span class="lt-ball ' + type + '">' + (n < 10 ? '0' + n : n) + '</span>'; }
  function msApi(p) {
    var sc = ''; try { sc = new URLSearchParams(location.search).get('sharecode') || ''; } catch (e) {}
    var sep = p.indexOf('?') >= 0 ? '&' : '?';
    return 'msapi/' + p + (sc ? sep + 'sharecode=' + encodeURIComponent(sc) : '');
  }

  function render(host, ctx) {
    root = host; toast = (ctx && ctx.toast) || function () {};
    if (!C) { host.innerHTML = '<div class="gd-empty">算法模块未加载，请刷新页面</div>'; return; }
    root.innerHTML =
      '<div class="cv-hero"><div><div class="ot-kicker">选号参考</div><h2>大乐透 · 双色球选号</h2>' +
      '<p>按当年开奖数据整理号码分布、遗漏与冷热，提供多种选号策略；命理八字为民俗娱乐参考。</p></div>' +
      '<div class="cv-badge" id="ltBadge">加载中…</div></div>' +

      '<div class="lt-bar">' +
        '<div class="lt-tabs" id="ltTabs">' +
          '<button class="lt-tab on" data-kind="dlt">大乐透</button>' +
          '<button class="lt-tab" data-kind="ssq">双色球</button>' +
        '</div>' +
        '<div class="lt-bar-r">' +
          '<select id="ltYear"></select>' +
          '<button class="ot-btn ghost" id="ltRefresh">更新当年数据</button>' +
        '</div>' +
      '</div>' +

      '<div class="lt-note">开奖为独立随机事件，历史分布不能预测未来。本工具仅作数据整理与娱乐参考，不构成中奖承诺。</div>' +

      '<div class="lt-grid">' +
        '<section class="lt-card lt-gen">' +
          '<div class="lt-card-h"><b>一键推荐</b><span class="wg-mini" id="ltGenMeta"></span></div>' +
          '<div class="lt-strategy" id="ltStrategy">' +
            [['balanced', '均衡'], ['hot', '热号'], ['cold', '冷号回补'], ['random', '机选'], ['bazi', '命理八字']]
              .map(function (s) { return '<button class="ot-btn ghost lt-st' + (s[0] === strategy ? ' on' : '') + '" data-st="' + s[0] + '">' + s[1] + '</button>'; }).join('') +
          '</div>' +
          '<details class="lt-bazi" id="ltBaziBox"' + (strategy === 'bazi' ? ' open' : '') + '>' +
            '<summary>命理八字设置（民俗娱乐，可选）</summary>' +
            '<div class="lt-bazi-body">' +
              '<div class="lt-bazi-row">' +
                '<label class="wg-field"><span>出生年</span><input id="bzY" type="number" placeholder="1990" /></label>' +
                '<label class="wg-field"><span>月</span><input id="bzM" type="number" placeholder="5" /></label>' +
                '<label class="wg-field"><span>日</span><input id="bzD" type="number" placeholder="15" /></label>' +
                '<label class="wg-field"><span>时(0-23)</span><input id="bzH" type="number" placeholder="10" /></label>' +
              '</div>' +
              '<button class="ot-btn ghost" id="bzCalc">排八字 · 看五行</button>' +
              '<div class="lt-bazi-out" id="bzOut">填写公历出生年月日时，排出四柱五行；喜用五行对应的号码尾数会获得轻微加权。</div>' +
            '</div>' +
          '</details>' +
          '<div class="lt-actions"><button class="ot-btn primary" id="ltGen">生成推荐号</button>' +
            '<button class="ot-btn ghost" id="ltCopy">复制号码</button></div>' +
          '<div class="lt-results" id="ltResults"><div class="gd-empty">点「生成推荐号」，结果会显示在这里。</div></div>' +
        '</section>' +

        '<section class="lt-card lt-stat">' +
          '<div class="lt-card-h"><b>本年号码分布</b><span class="wg-mini" id="ltStatMeta"></span></div>' +
          '<div class="lt-subtabs"><button class="lt-sub on" data-zone="front" id="ltSubFront">前区 / 红球</button>' +
            '<button class="lt-sub" data-zone="back" id="ltSubBack">后区 / 蓝球</button></div>' +
          '<div class="lt-dist" id="ltDist"></div>' +
          '<div class="lt-summary" id="ltSummary"></div>' +
        '</section>' +

        '<section class="lt-card lt-hist">' +
          '<div class="lt-card-h"><b>本年历史开奖</b><span class="wg-mini" id="ltHistMeta"></span></div>' +
          '<div class="lt-list" id="ltList"></div>' +
        '</section>' +
      '</div>' +
      '<div class="ai-status" id="ltStatus"></div>';

    // 事件
    $$('#ltTabs .lt-tab').forEach(function (b) { b.onclick = function () { kind = b.getAttribute('data-kind'); switchKind(); }; });
    $$('#ltStrategy .lt-st').forEach(function (b) { b.onclick = function () { strategy = b.getAttribute('data-st'); $$('#ltStrategy .lt-st').forEach(function (x) { x.classList.toggle('on', x === b); }); $('#ltBaziBox').open = strategy === 'bazi'; }; });
    $('#ltYear').onchange = function () { year = this.value; reloadYear(); };
    $('#ltGen').onclick = generate;
    $('#ltCopy').onclick = copyResults;
    $('#ltRefresh').onclick = refresh;
    $('#bzCalc').onclick = calcBazi;
    $('#ltSubFront').onclick = function () { drawDist('front'); };
    $('#ltSubBack').onclick = function () { drawDist('back'); };
    $('#ltList').onchange = function () {};

    loadData();
  }

  function loadData() {
    status('正在加载开奖数据…');
    Promise.all(['dlt', 'ssq'].map(function (k) {
      return fetch('lottery/' + k + '.json?v=51').then(function (r) {
        if (!r.ok) throw new Error(k + ' 数据加载失败'); return r.json();
      });
    })).then(function (arr) {
      DATA.dlt = arr[0]; DATA.ssq = arr[1];
      var years = {};
      ['dlt', 'ssq'].forEach(function (k) { Object.keys(DATA[k].years || {}).forEach(function (y) { years[y] = 1; }); });
      var ys = Object.keys(years).sort().reverse();
      $('#ltYear').innerHTML = ys.map(function (y) { return '<option value="' + y + '">' + y + ' 年</option>'; }).join('');
      year = ys[0] || String(new Date().getFullYear());
      $('#ltYear').value = year;
      var upd = DATA.dlt.updated || DATA.ssq.updated || '';
      $('#ltBadge').textContent = '数据更新 ' + upd;
      reloadYear();
      status('已加载 ' + ys.join('、') + ' 开奖数据（更新于 ' + upd + '）');
    }).catch(function (e) {
      $('#ltBadge').textContent = '数据未加载';
      status('数据加载失败：' + e.message);
      toast('开奖数据加载失败：' + e.message);
    });
  }
  function switchKind() {
    $$('#ltTabs .lt-tab').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-kind') === kind); });
    results = [];
    $('#ltResults').innerHTML = '<div class="gd-empty">点「生成推荐号」，结果会显示在这里。</div>';
    reloadYear();
  }
  function reloadYear() {
    if (!DATA[kind]) return;
    records = (DATA[kind].years && DATA[kind].years[year]) || [];
    st = C.stats(kind, records);
    $('#ltStatMeta').textContent = year + ' 年 · ' + records.length + ' 期';
    $('#ltGenMeta').textContent = C.CONFIG[kind].name + ' · ' + records.length + ' 期样本';
    $('#ltHistMeta').textContent = '共 ' + records.length + ' 期';
    drawDist('front'); drawHistory();
    status('已载入 ' + C.CONFIG[kind].name + year + ' 年 ' + records.length + ' 期开奖数据');
  }
  function drawDist(zone) {
    if (!st) return;
    $('#ltSubFront').classList.toggle('on', zone === 'front');
    $('#ltSubBack').classList.toggle('on', zone === 'back');
    var arr = st[zone], max = zone === 'front' ? st.frontMaxFreq : st.backMaxFreq;
    var cfg = C.CONFIG[kind];
    var poolMax = zone === 'front' ? cfg.frontMax : cfg.backMax;
    var hot = arr.slice().sort(function (a, b) { return b.freq - a.freq; }).slice(0, 5).map(function (x) { return x.n; });
    var cold = arr.slice().sort(function (a, b) { return b.missing - a.missing; }).slice(0, 5).map(function (x) { return x.n; });
    $('#ltDist').innerHTML = '<div class="lt-bars">' + arr.map(function (x) {
      var pct = max ? Math.max(3, x.freq / max * 100) : 3;
      var cls = hot.indexOf(x.n) >= 0 ? ' hot' : (cold.indexOf(x.n) >= 0 ? ' cold' : '');
      return '<div class="lt-bar-item' + cls + '" title="号码 ' + x.n + ' · 出现 ' + x.freq + ' 次 · 遗漏 ' + x.missing + ' 期">' +
        '<span class="lt-bar-n">' + x.n + '</span>' +
        '<span class="lt-bar-track"><i style="width:' + pct.toFixed(1) + '%"></i></span>' +
        '<span class="lt-bar-v">' + x.freq + '</span></div>';
    }).join('') + '</div>';
    $('#ltSummary').innerHTML = '<div class="lt-chips"><span class="wg-mini">高频</span>' + hot.map(function (n) { return '<span class="lt-mini hot">' + n + '</span>'; }).join('') +
      '</div><div class="lt-chips"><span class="wg-mini">久未开出</span>' + cold.map(function (n) { return '<span class="lt-mini cold">' + n + '</span>'; }).join('') + '</div>';
  }
  function drawHistory() {
    $('#ltList').innerHTML = records.slice().reverse().slice(0, 60).map(function (r) {
      return '<div class="lt-row"><span class="lt-issue">' + esc(r.issue) + '</span>' +
        '<span class="lt-date">' + esc(r.date || '') + '</span>' +
        '<span class="lt-nums">' + r.front.map(function (n) { return ball(n, 'f'); }).join('') +
        '<i class="lt-sep">|</i>' + r.back.map(function (n) { return ball(n, 'b'); }).join('') + '</span></div>';
    }).join('') || '<div class="gd-empty">本年暂无开奖数据</div>';
  }
  function calcBazi() {
    var y = $('#bzY').value, m = $('#bzM').value, d = $('#bzD').value, h = $('#bzH').value;
    if (!y || !m || !d) { toast('请填出生年月日'); return; }
    if (h === '') h = '12';
    baziInfo = C.bazi(+y, +m, +d, +h);
    if (!baziInfo) { toast('日期超出范围（1900-2100）'); return; }
    var ganwx = { 甲: '木', 乙: '木', 丙: '火', 丁: '火', 戊: '土', 己: '土', 庚: '金', 辛: '金', 壬: '水', 癸: '水' };
    var zhiwx = { 子: '水', 丑: '土', 寅: '木', 卯: '木', 辰: '土', 巳: '火', 午: '火', 未: '土', 申: '金', 酉: '金', 戌: '土', 亥: '水' };
    var pillars = baziInfo.pillars.map(function (p) {
      return '<span class="lt-pillar"><b>' + p.g + p.z + '</b><i>' + (ganwx[p.g] || '') + (zhiwx[p.z] || '') + '</i></span>';
    }).join('');
    $('#bzOut').innerHTML = '<div class="lt-pillars">' + pillars + '</div>' +
      '<div class="lt-wxcount">五行：' + C.WX.map(function (w) { return w + ' ' + baziInfo.count[w]; }).join(' · ') + '</div>' +
      '<div class="lt-favor">喜用：<b>' + (baziInfo.favor.join('、') || '平衡') + '</b>' +
      (baziInfo.avoid.length ? ' · 忌：' + baziInfo.avoid.join('、') : '') + '</div>' +
      '<div class="wg-mini">喜用五行的号码尾数（如木=3/8）将获得轻微加权。民俗娱乐，仅供参考。</div>';
    status('八字已排：喜用 ' + baziInfo.favor.join('、'));
  }
  function generate() {
    if (busy) return;
    if (!records.length) { toast('本年暂无开奖数据'); return; }
    var opts = { strategy: strategy };
    if (strategy === 'bazi') {
      if (!baziInfo) { toast('请先点「排八字 · 看五行」'); return; }
      opts.bazi = baziInfo;
    }
    var r = C.recommend(kind, records, opts);
    if (!r) { toast('生成失败：无可用数据'); return; }
    results.unshift(r); results = results.slice(0, 12);
    drawResults();
    var label = { balanced: '均衡', hot: '热号', cold: '冷号回补', random: '机选', bazi: '命理八字' }[strategy];
    status('已生成 ' + C.CONFIG[kind].name + ' ' + label + '推荐号' + (r.withBazi ? '（含八字喜用）' : ''));
  }
  function drawResults() {
    var cfg = C.CONFIG[kind];
    var label = { balanced: '均衡', hot: '热号', cold: '冷号回补', random: '机选', bazi: '命理八字' };
    $('#ltResults').innerHTML = results.map(function (r, i) {
      return '<div class="lt-result"><div class="lt-result-h"><b>' + label[r.strategy] + '推荐 ' + (results.length - i) + '</b>' +
        '<span class="wg-mini">' + (r.withBazi ? '含八字 · ' : '') + C.CONFIG[r.kind].name + '</span></div>' +
        '<div class="lt-result-nums">' + r.front.map(function (n) { return ball(n, cfg === C.CONFIG.dlt ? 'f' : 'r'); }).join('') +
        '<i class="lt-sep">|</i>' + r.back.map(function (n) { return ball(n, 'b'); }).join('') + '</div></div>';
    }).join('');
  }
  function copyResults() {
    if (!results.length) { toast('请先生成推荐号'); return; }
    var txt = results.map(function (r) {
      var cfg = C.CONFIG[r.kind];
      return C.CONFIG[r.kind].name + '(' + (r.front.join(' ') + ' + ' + r.back.join(' ')) + ')';
    }).join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt);
    toast('已复制 ' + results.length + ' 组号码');
  }
  function refresh() {
    status('正在更新当年数据…');
    fetch(msApi('lottery/refresh?year=' + year + '&kind=' + kind), { method: 'POST' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) {
        if (d && d.ok && d.data) { DATA[kind] = d.data; reloadYear(); toast('已更新 ' + d.count + ' 期开奖数据'); }
        else throw new Error(d && d.error || '返回异常');
      }).catch(function (e) {
        toast('在线更新不可用，当前使用预置数据');
        status('在线更新不可用（' + e.message + '）。静态版需重新运行 refresh_lottery.py 并发布。');
      });
  }

  window.TQNativeLottery = {
    render: render,
    _debug: {
      getState: function () { return { kind: kind, year: year, strategy: strategy, records: records.length, results: results, bazi: baziInfo }; },
      setKind: function (k) { kind = k; switchKind(); },
      setYear: function (y) { year = y; reloadYear(); },
      generate: generate, calcBazi: calcBazi
    }
  };
})();
