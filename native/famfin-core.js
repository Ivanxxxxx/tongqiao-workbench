/* 统侨科工作台 · 家庭账本核心逻辑 v60
 * 纯数据层：成员 / 分类 / 账户 / 流水 / 年度预算计划项 / 还款提醒 / 周期记账 / 统计 / CSV。
 * 不依赖 DOM，可被 Node 直接 require 做单测；浏览器挂到 window.TQFamFinCore。
 * 日期统一 YYYY-MM-DD；金额以元为单位的数字，展示层再格式化。
 * v59 还款按年归属：repayments = [{ id, year, name, member, day(1-31), mode(fixed|custom), amount, amounts, account, note, paid:{'YYYY-MM':true} }]
 *   每笔还款只属于 year 这一年（与预算 plans[year] 一致）；切到别的年份不显示、不计入。
 *   老数据没有 year 的，norm 时自动归到当前预算年，不丢历史。
 *   每月还款日超过当月天数时按当月最后一天（如 31 日在小月按 30/28 日）；paid 按月记录已还。
 * v55 预算结构：budgets.plans[year] = 预算项数组，每项 = { id, member, cat, name, mode, ... }
 *   mode: once 单次某月 | monthly 起止月每月 | multi 多个月份各一次 | custom 分月不同金额
 *   兼容旧版 byYear / byCat：norm 时自动迁移为 custom 预算项，不丢历史数据。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.TQFamFinCore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var KEY = 'tq_famfin_v1';

  // 内置分类字典（可在界面改名 / 删除 / 新增；id 稳定，改名不影响历史流水）
  var CATEGORIES = {
    expense: [
      { id: 'food', name: '餐饮' }, { id: 'transport', name: '交通' },
      { id: 'shopping', name: '购物' }, { id: 'housing', name: '居住' },
      { id: 'daily', name: '日用' }, { id: 'fun', name: '娱乐' },
      { id: 'medical', name: '医疗' }, { id: 'edu', name: '教育' },
      { id: 'gift', name: '人情' }, { id: 'travel', name: '旅行' },
      { id: 'telecom', name: '通信' }, { id: 'clothes', name: '服饰' },
      { id: 'pet', name: '宠物' }, { id: 'sport', name: '运动' },
      { id: 'other_e', name: '其他' }
    ],
    income: [
      { id: 'salary', name: '工资' }, { id: 'bonus', name: '奖金' },
      { id: 'parttime', name: '兼职' }, { id: 'invest', name: '理财' },
      { id: 'reimburse', name: '报销' }, { id: 'redpacket', name: '红包' },
      { id: 'other_i', name: '其他' }
    ]
  };
  var DEFAULT_MEMBERS = [{ id: 'm_me', name: '我' }, { id: 'm_partner', name: '对象' }];
  var ACCOUNT_TYPES = ['现金', '银行卡', '支付宝', '微信', '信用卡', '其他'];
  var CAT_COLOR = {
    food: '#e0789f', transport: '#7fa8d8', shopping: '#a78bcf', housing: '#e3a35c',
    daily: '#63b79a', fun: '#d946a6', medical: '#d2556f', edu: '#6a9bcc',
    gift: '#e0789f', travel: '#5bb5a0', telecom: '#8fa4c8', clothes: '#c65b85',
    pet: '#c99a5b', sport: '#4fa88a', other_e: '#a08b70',
    salary: '#3f9e78', bonus: '#63b79a', parttime: '#5bb5a0', invest: '#6a9bcc',
    reimburse: '#7fa8d8', redpacket: '#e0789f', other_i: '#a08b70'
  };

  function nowYear() { return new Date().getFullYear(); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function uid() { return 'ff' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isCat(c) { return c && c.id && c.name; }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? Math.round(n * 100) / 100 : 0; }
  function r2(n) { return Math.round(n * 100) / 100; }

  // 把各种用户输入归一成 YYYY-MM-DD；无法识别返回 ''
  function normalizeDate(v) {
    if (v == null) return '';
    var s = String(v).trim();
    var m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (m) return m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]);
    m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    return '';
  }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function blank() {
    return {
      version: 2,
      members: clone(DEFAULT_MEMBERS),
      cats: clone(CATEGORIES),
      accounts: [
        { id: 'a_cash', name: '现金', type: '现金', init: 0 },
        { id: 'a_bank', name: '银行卡', type: '银行卡', init: 0 },
        { id: 'a_alipay', name: '支付宝', type: '支付宝', init: 0 },
        { id: 'a_wechat', name: '微信', type: '微信', init: 0 }
      ],
      txns: [],
      // 年度预算项：plans[year] = [预算项...]（成员 × 事项 × 发生月份）
      budgets: { year: nowYear(), plans: {} },
      // 还款提醒：每月几号还、还多少（房贷 / 车贷 / 信用卡…）；每笔带 year，按年归属
      repayments: [],
      recurring: []
    };
  }

  // ---------- 预算项归一化（v55 年度计划项）----------
  var MODES = ['once', 'monthly', 'multi', 'custom'];
  var REPAY_ROW_ID = '__repay'; // 预算「还款」合并行的固定 id（分类表 / 执行表 / 合并表共用）
  function clampMonth(v) { var m = parseInt(v, 10); return (m >= 1 && m <= 12) ? m : 1; }

  // 单个预算项清洗：成员/分类/名称/发生方式/月份/金额 全部容错
  function normPlanItem(d, raw) {
    if (!raw || typeof raw !== 'object') return null;
    var memberIds = d.members.map(function (m) { return m.id; });
    var member = memberIds.indexOf(String(raw.member)) >= 0 ? String(raw.member) : memberIds[0];
    var cats = allCats(d, 'expense');
    var cat = cats.some(function (c) { return c.id === raw.cat; }) ? String(raw.cat) : (cats[0] ? cats[0].id : 'other_e');
    var mode = MODES.indexOf(raw.mode) >= 0 ? raw.mode : 'once';
    var item = {
      id: raw.id ? String(raw.id) : uid(),
      member: member, cat: cat,
      name: String(raw.name == null ? '' : raw.name).trim().slice(0, 24) || catName(d, 'expense', cat),
      mode: mode,
      amount: r2(Math.max(0, num(raw.amount))),
      month: clampMonth(raw.month),
      from: clampMonth(raw.from), to: clampMonth(raw.to),
      months: [], amounts: {},
      note: String(raw.note == null ? '' : raw.note).trim().slice(0, 60)
    };
    if (item.from > item.to) { var t = item.from; item.from = item.to; item.to = t; }
    if (Array.isArray(raw.months)) {
      var seen = {};
      raw.months.forEach(function (x) {
        var m = parseInt(x, 10);
        if (m >= 1 && m <= 12 && !seen[m]) { seen[m] = 1; item.months.push(m); }
      });
      item.months.sort(function (a, b) { return a - b; });
    }
    if (raw.amounts && typeof raw.amounts === 'object') {
      for (var mo = 1; mo <= 12; mo++) {
        var v = r2(num(raw.amounts[String(mo)] != null ? raw.amounts[String(mo)] : raw.amounts[mo]));
        if (v > 0) item.amounts[String(mo)] = v;
      }
    }
    return item;
  }

  function normPlans(d, rawPlans) {
    var out = {};
    if (!rawPlans || typeof rawPlans !== 'object') return out;
    Object.keys(rawPlans).forEach(function (yk) {
      if (!/^\d{4}$/.test(yk) || !Array.isArray(rawPlans[yk])) return;
      var list = [];
      rawPlans[yk].forEach(function (raw) {
        var it = normPlanItem(d, raw);
        if (it) list.push(it);
      });
      if (list.length) out[yk] = list;
    });
    return out;
  }

  // 旧版「年×成员×月×分类」矩阵 → 预算项：按成员+分类合并成一个「分月自定」项
  function migrateByYearPlans(d, raw) {
    var out = {};
    if (!raw || typeof raw !== 'object') return out;
    d.members.forEach(function (m) {
      Object.keys(raw).forEach(function (yk) {
        if (!/^\d{4}$/.test(yk)) return;
        var yr = raw[yk]; if (!yr || typeof yr !== 'object') return;
        var mm = yr[m.id]; if (!mm || typeof mm !== 'object') return;
        var catMaps = {};
        for (var mo = 1; mo <= 12; mo++) {
          var cell = mm[String(mo)];
          if (!cell || typeof cell !== 'object') continue;
          Object.keys(cell).forEach(function (cid) {
            if (!allCats(d, 'expense').some(function (c) { return c.id === cid; })) return;
            var v = num(cell[cid]);
            if (v <= 0) return;
            if (!catMaps[cid]) catMaps[cid] = {};
            catMaps[cid][String(mo)] = r2((catMaps[cid][String(mo)] || 0) + v);
          });
        }
        Object.keys(catMaps).forEach(function (cid) {
          var it = normPlanItem(d, { member: m.id, cat: cid, name: catName(d, 'expense', cid), mode: 'custom', amounts: catMaps[cid], note: '由旧版月度预算迁移' });
          if (it) { if (!out[yk]) out[yk] = []; out[yk].push(it); }
        });
      });
    });
    return out;
  }

  // 更旧的「年度分类预算」→ 12 个月均摊成预算项
  function migrateByCatPlans(d, byCat, year) {
    var out = {}, list = [], mid = d.members[0].id;
    Object.keys(byCat || {}).forEach(function (cid) {
      if (!allCats(d, 'expense').some(function (c) { return c.id === cid; })) return;
      var v = r2(num(byCat[cid]) / 12);
      if (v <= 0) return;
      var amounts = {};
      for (var m = 1; m <= 12; m++) amounts[String(m)] = v;
      var it = normPlanItem(d, { member: mid, cat: cid, name: catName(d, 'expense', cid), mode: 'custom', amounts: amounts, note: '由旧版年度预算迁移' });
      if (it) list.push(it);
    });
    if (list.length) out[String(year)] = list;
    return out;
  }

  // 归一化：容错老数据 / 外部导入
  function norm(d) {
    var b = blank();
    if (!d || typeof d !== 'object') return b;

    // 成员
    if (Array.isArray(d.members) && d.members.length) {
      var seen = {};
      var ms = [];
      d.members.forEach(function (m) {
        if (!m || !m.id) return;
        var id = String(m.id);
        if (seen[id]) return;
        seen[id] = 1;
        ms.push({ id: id, name: String(m.name == null ? '' : m.name).trim() || '成员' });
      });
      if (ms.length) b.members = ms;
    }

    // 分类：新版直接读 cats；旧版 = 内置 + customCats
    if (d.cats && typeof d.cats === 'object') {
      ['expense', 'income'].forEach(function (tp) {
        if (!Array.isArray(d.cats[tp])) return;
        var seenC = {}, list = [];
        d.cats[tp].forEach(function (c) {
          if (!isCat(c) || seenC[c.id]) return;
          seenC[c.id] = 1;
          list.push({ id: String(c.id), name: String(c.name).trim() || '未命名' });
        });
        if (list.length) b.cats[tp] = list;
      });
    } else {
      if (d.customCats && typeof d.customCats === 'object') {
        ['expense', 'income'].forEach(function (tp) {
          var extra = Array.isArray(d.customCats[tp]) ? d.customCats[tp] : [];
          extra.forEach(function (c) {
            if (!isCat(c)) return;
            if (!b.cats[tp].some(function (x) { return x.id === c.id; })) {
              b.cats[tp].push({ id: String(c.id), name: String(c.name).trim() || '未命名' });
            }
          });
        });
      }
    }

    // 账户
    b.accounts = Array.isArray(d.accounts) && d.accounts.length ? d.accounts.map(function (a) {
      return { id: a.id || uid(), name: String(a.name || '账户'), type: a.type || '其他', init: num(a.init) };
    }) : b.accounts;

    // 预算年先定下来：老还款没有 year 时归到当前预算年（v59）
    b.budgets.year = (d.budgets && +d.budgets.year) || nowYear();

    // 还款提醒（v59：每笔按 year 归属）
    b.repayments = normRepayments(b, d.repayments);

    // 预算：v55 plans 优先；老数据 byYear / byCat 自动迁移为预算项
    var memberIds = b.members.map(function (m) { return m.id; });
    if (d.budgets && d.budgets.plans && typeof d.budgets.plans === 'object') {
      b.budgets.plans = normPlans(b, d.budgets.plans);
    } else if (d.budgets && d.budgets.byYear && typeof d.budgets.byYear === 'object') {
      b.budgets.plans = migrateByYearPlans(b, d.budgets.byYear);
    } else if (d.budgets && typeof d.budgets === 'object' && d.budgets.byCat && typeof d.budgets.byCat === 'object') {
      b.budgets.plans = migrateByCatPlans(b, d.budgets.byCat, b.budgets.year);
    }

    // 流水
    b.txns = Array.isArray(d.txns) ? d.txns.map(function (t) {
      var type = (t.type === 'income' || t.type === 'transfer') ? t.type : 'expense';
      return {
        id: t.id || uid(), type: type, amount: num(t.amount),
        cat: String(t.cat || (type === 'income' ? 'other_i' : 'other_e')),
        member: (t.member && memberIds.indexOf(String(t.member)) >= 0) ? String(t.member) : memberIds[0],
        account: String(t.account || b.accounts[0].id),
        toAccount: t.toAccount ? String(t.toAccount) : '',
        date: normalizeDate(t.date) || today(),
        note: String(t.note || ''),
        recurringKey: t.recurringKey ? String(t.recurringKey) : undefined
      };
    }) : [];

    // 周期记账
    b.recurring = Array.isArray(d.recurring) ? d.recurring.map(function (r) {
      return {
        id: r.id || uid(), type: (r.type === 'income') ? 'income' : 'expense',
        amount: num(r.amount), cat: String(r.cat || 'food'),
        member: (r.member && memberIds.indexOf(String(r.member)) >= 0) ? String(r.member) : memberIds[0],
        account: String(r.account || b.accounts[0].id), day: Math.max(1, Math.min(28, +r.day || 1)),
        note: String(r.note || '')
      };
    }) : [];

    return b;
  }

  // ---------- 成员 ----------
  function memberName(d, id) {
    for (var i = 0; i < d.members.length; i++) if (d.members[i].id === id) return d.members[i].name;
    return '成员';
  }
  function renameMember(d, id, name) {
    name = String(name == null ? '' : name).trim();
    if (!name) return false;
    if (d.members.some(function (m) { return m.id !== id && m.name === name; })) return false;
    for (var i = 0; i < d.members.length; i++) if (d.members[i].id === id) { d.members[i].name = name; return true; }
    return false;
  }

  // ---------- 分类 ----------
  function allCats(d, type) {
    return (d.cats && (d.cats[type] || [])) || [];
  }
  function catName(d, type, id) {
    var list = allCats(d, type);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name;
    return '未分类';
  }
  function colorOf(d, type, id) { return CAT_COLOR[id] || (type === 'income' ? '#3f9e78' : '#a08b70'); }
  function accountName(d, id) {
    for (var i = 0; i < d.accounts.length; i++) if (d.accounts[i].id === id) return d.accounts[i].name;
    return '未知账户';
  }
  function addCat(d, type, name) {
    if (type !== 'expense' && type !== 'income') return null;
    name = String(name == null ? '' : name).trim();
    if (!name) return null;
    if (allCats(d, type).some(function (c) { return c.name === name; })) return null;
    if (allCats(d, type).length >= 40) return null;
    var c = { id: 'c_' + type + '_' + Math.random().toString(36).slice(2, 8), name: name };
    d.cats[type].push(c);
    return c.id;
  }
  function updateCat(d, type, id, name) {
    name = String(name == null ? '' : name).trim();
    if (!name) return false;
    var list = allCats(d, type), target = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) target = list[i];
    if (!target) return false;
    if (list.some(function (c) { return c.id !== id && c.name === name; })) return false;
    target.name = name;
    return true;
  }
  function delCat(d, type, id) {
    var list = allCats(d, type);
    if (list.length <= 1) return false;
    if (!list.some(function (c) { return c.id === id; })) return false;
    if (d.txns.some(function (t) { return t.cat === id; })) return false;
    if (d.recurring && d.recurring.some(function (r) { return r.cat === id; })) return false;
    d.cats[type] = list.filter(function (c) { return c.id !== id; });
    // 清掉预算计划项里引用该分类的事项（budgets.plans 为现行结构；byYear 为老数据兜底）
    if (d.budgets && d.budgets.plans) {
      Object.keys(d.budgets.plans).forEach(function (yk) {
        var kept = (d.budgets.plans[yk] || []).filter(function (it) { return it.cat !== id; });
        if (kept.length) d.budgets.plans[yk] = kept; else delete d.budgets.plans[yk];
      });
    }
    Object.keys((d.budgets && d.budgets.byYear) || {}).forEach(function (yk) {
      var yr = d.budgets.byYear[yk] || {};
      Object.keys(yr).forEach(function (mid) {
        var mm = yr[mid] || {};
        Object.keys(mm).forEach(function (mk) {
          if (mm[mk] && mm[mk][id] !== undefined) {
            delete mm[mk][id];
            if (!Object.keys(mm[mk]).length) delete mm[mk];
          }
        });
        if (!Object.keys(mm).length) delete yr[mid];
      });
    });
    return true;
  }
  // 旧 API 兼容
  function addCustomCat(d, type, name) { return addCat(d, type, name); }
  function delCustomCat(d, type, id) { return delCat(d, type, id); }

  // ---------- 预算（年度计划项：事项 × 成员 × 发生月份）----------
  function ensurePlans(d, year) {
    if (!d.budgets.plans) d.budgets.plans = {};
    var yk = String(year);
    if (!Array.isArray(d.budgets.plans[yk])) d.budgets.plans[yk] = [];
    return d.budgets.plans[yk];
  }

  // 单个预算项展开成 12 个月金额：[m1..m12]、全年合计 total、发生次数 count
  function itemPlan(item) {
    var months = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], total = 0, count = 0;
    function add(m, v) {
      m = parseInt(m, 10); v = r2(Math.max(0, num(v)));
      if (m >= 1 && m <= 12 && v > 0) months[m - 1] = r2(months[m - 1] + v);
    }
    if (item.mode === 'once') add(item.month, item.amount);
    else if (item.mode === 'monthly') {
      for (var m = clampMonth(item.from); m <= clampMonth(item.to); m++) add(m, item.amount);
    } else if (item.mode === 'multi') {
      (item.months || []).forEach(function (m) { add(m, item.amount); });
    } else if (item.mode === 'custom') {
      Object.keys(item.amounts || {}).forEach(function (k) { add(+k, item.amounts[k]); });
    }
    months.forEach(function (v) { if (v > 0) { total = r2(total + v); count++; } });
    return { months: months, total: total, count: count };
  }

  function planItems(d, year, memberId) {
    var list = (d.budgets.plans && d.budgets.plans[String(year)]) || [];
    return memberId ? list.filter(function (it) { return it.member === memberId; }) : list.slice();
  }

  // 年度预算总览：全员/各成员全年、12 个月合计与各成员分摊、最高月
  // v57：每月还款（repayments）并入合计与月度分摊；repay* 字段单独给出还款部分
  function budgetPlan(d, year) {
    var items = planItems(d, year);
    var byMember = d.members.map(function (m) {
      return { id: m.id, name: m.name, annual: 0, months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], itemCount: 0, count: 0, repayAnnual: 0, repayCount: 0, repayItemCount: 0, repayPaidAnnual: 0 };
    });
    var mapM = {}; byMember.forEach(function (p) { mapM[p.id] = p; });
    var months = [];
    for (var i = 0; i < 12; i++) months.push({ m: i + 1, total: 0, byMember: {}, count: 0 });
    var monthTotals = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    items.forEach(function (it) {
      var p = mapM[it.member] || mapM[d.members[0].id];
      var pl = itemPlan(it);
      if (p) {
        p.itemCount++;
        p.count += pl.count;
        p.annual = r2(p.annual + pl.total);
        for (var k = 0; k < 12; k++) if (pl.months[k] > 0) p.months[k] = r2(p.months[k] + pl.months[k]);
      }
      for (var k2 = 0; k2 < 12; k2++) {
        var v = pl.months[k2];
        if (v > 0) {
          monthTotals[k2] = r2(monthTotals[k2] + v);
          months[k2].total = r2(months[k2].total + v);
          months[k2].count++;
          if (p) months[k2].byMember[p.id] = r2((months[k2].byMember[p.id] || 0) + v);
        }
      }
    });
    // 还款提醒并入预算：每月固定还款金额算进当月/全年合计与成员分摊
    var rep = repaymentPlan(d, year);
    var repM = {}; rep.byMember.forEach(function (p) { repM[p.id] = p; });
    byMember.forEach(function (p) {
      var r = repM[p.id];
      if (!r || r.annual <= 0) return;
      p.repayAnnual = r.annual;
      p.repayCount = r.count;
      p.repayItemCount = r.itemCount;
      p.repayPaidAnnual = r.paidAnnual;
      p.annual = r2(p.annual + r.annual);
      p.count += r.count;
      for (var k = 0; k < 12; k++) {
        if (r.months[k] > 0) {
          p.months[k] = r2(p.months[k] + r.months[k]);
          months[k].byMember[p.id] = r2((months[k].byMember[p.id] || 0) + r.months[k]);
        }
      }
    });
    for (var rm = 0; rm < 12; rm++) {
      var rv = rep.monthTotals[rm];
      if (rv > 0) {
        monthTotals[rm] = r2(monthTotals[rm] + rv);
        months[rm].total = r2(months[rm].total + rv);
        months[rm].count += rep.months[rm].count;
      }
    }
    var annual = 0;
    monthTotals.forEach(function (v) { annual = r2(annual + v); });
    var peak = { m: 0, total: 0 };
    monthTotals.forEach(function (v, i) { if (v > peak.total) peak = { m: i + 1, total: v }; });
    return {
      year: year, items: items, byMember: byMember, months: months,
      monthTotals: monthTotals, annual: annual, avgMonth: r2(annual / 12),
      peak: peak, itemCount: items.length,
      repayAnnual: rep.annual, repayCount: rep.count, repayItemCount: rep.itemCount,
      repayPaidAnnual: rep.paidAnnual, monthRepay: rep.monthTotals
    };
  }

  // 某人某年预算项的展开清单（UI 渲染「每月固定 / 各月份」用）
  function memberPlan(d, year, memberId) {
    var list = planItems(d, year, memberId).map(function (it) {
      return { item: it, plan: itemPlan(it) };
    });
    return list;
  }

  function addBudgetItem(d, year, raw) {
    var list = ensurePlans(d, year);
    var it = normPlanItem(d, raw);
    if (!it) return null;
    list.push(it);
    return it;
  }
  function updateBudgetItem(d, year, id, patch) {
    var list = ensurePlans(d, year);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) {
      var merged = Object.assign({}, list[i], patch || {}, { id: list[i].id });
      var it = normPlanItem(d, merged);
      if (!it) return null;
      list[i] = it;
      return it;
    }
    return null;
  }
  function delBudgetItem(d, year, id) {
    var list = ensurePlans(d, year);
    var before = list.length;
    var kept = list.filter(function (it) { return it.id !== id; });
    if (kept.length) d.budgets.plans[String(year)] = kept; else delete d.budgets.plans[String(year)];
    return kept.length < before;
  }

  // 兼容旧接口：按成员/月份/分类取预算 = 该成员当年所有预算项在该格子的计划合计
  function getBudget(d, year, memberId, month, catId) {
    var total = 0;
    planItems(d, year, memberId).forEach(function (it) {
      if (it.cat !== catId) return;
      total = r2(total + itemPlan(it).months[clampMonth(month) - 1] || 0);
    });
    return total;
  }
  // 兼容旧接口：写某格预算 → 归到该成员该分类的「分月自定」项里（没有则新建）
  function setBudget(d, year, memberId, month, catId, amount) {
    var list = ensurePlans(d, year);
    var mk = String(clampMonth(month)), v = r2(Math.max(0, num(amount)));
    var target = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].member === memberId && list[i].cat === catId && list[i].mode === 'custom') { target = list[i]; break; }
    }
    if (!target) {
      if (v <= 0) return;
      target = normPlanItem(d, { member: memberId, cat: catId, name: catName(d, 'expense', catId), mode: 'custom', amounts: {}, note: '' });
      if (!target) return;
      list.push(target);
    }
    var amounts = Object.assign({}, target.amounts || {});
    if (v > 0) amounts[mk] = v; else delete amounts[mk];
    if (!Object.keys(amounts).length) {
      d.budgets.plans[String(year)] = list.filter(function (it) { return it.id !== target.id; });
      if (!d.budgets.plans[String(year)].length) delete d.budgets.plans[String(year)];
      return;
    }
    target.amounts = amounts;
    target.amount = 0;
  }

  // 兼容旧网格视图：rows 按分类 × 12 月（数据来自预算项展开）
  function budgetGrid(d, year, memberId) {
    var cats = allCats(d, 'expense');
    var list = planItems(d, year, memberId);
    var cellsByCat = {};
    cats.forEach(function (c) { cellsByCat[c.id] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; });
    list.forEach(function (it) {
      var pl = itemPlan(it);
      if (!cellsByCat[it.cat]) return;
      for (var m = 0; m < 12; m++) if (pl.months[m] > 0) cellsByCat[it.cat][m] = r2(cellsByCat[it.cat][m] + pl.months[m]);
    });
    var rows = cats.map(function (c) {
      var cells = cellsByCat[c.id], total = 0;
      cells.forEach(function (v) { total = r2(total + v); });
      return { id: c.id, name: c.name, cells: cells, total: total };
    });
    // v57：每月还款并入（作为「还款」行排在分类之后，计入月度/年度合计）
    var rep = repaymentPlan(d, year, memberId || '');
    if (rep.annual > 0) rows.push({ id: REPAY_ROW_ID, name: '还款', cells: rep.monthTotals.slice(), total: rep.annual });
    var monthTotals = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], annual = 0;
    rows.forEach(function (r) {
      for (var m = 0; m < 12; m++) monthTotals[m] = r2(monthTotals[m] + r.cells[m]);
    });
    monthTotals.forEach(function (v) { annual = r2(annual + v); });
    return {
      year: year, memberId: memberId, rows: rows, monthTotals: monthTotals,
      annual: annual, avgMonth: r2(annual / 12), items: list, repayAnnual: rep.annual
    };
  }
  // 兼容旧合并视图：rows 带 byMember；另附 items（含「还款」合并行）
  function budgetMerge(d, year) {
    var rep = repaymentPlan(d, year);
    var catDefs = allCats(d, 'expense').map(function (c) { return { id: c.id, name: c.name }; });
    if (rep.annual > 0) catDefs.push({ id: REPAY_ROW_ID, name: '还款' });
    var per = d.members.map(function (m) {
      var g = budgetGrid(d, year, m.id), rowMap = {};
      g.rows.forEach(function (r) { rowMap[r.id] = r; });
      return { id: m.id, name: m.name, annual: g.annual, monthTotals: g.monthTotals, grid: g, rowMap: rowMap };
    });
    var rows = catDefs.map(function (c) {
      var byMember = {}, total = 0, months = [];
      per.forEach(function (p) {
        var v = p.rowMap[c.id] ? p.rowMap[c.id].total : 0;
        byMember[p.id] = v;
        total = r2(total + v);
      });
      for (var m = 0; m < 12; m++) {
        var mt = 0;
        per.forEach(function (p) { mt = r2(mt + (p.rowMap[c.id] ? p.rowMap[c.id].cells[m] : 0)); });
        months.push(mt);
      }
      return { id: c.id, name: c.name, byMember: byMember, total: total, cells: months };
    });
    var monthTotals = [], annual = 0;
    for (var m3 = 0; m3 < 12; m3++) {
      var t = 0;
      per.forEach(function (p) { t = r2(t + p.monthTotals[m3]); });
      monthTotals.push(t);
      annual = r2(annual + t);
    }
    return {
      year: year, rows: rows,
      perMember: per.map(function (p) { return { id: p.id, name: p.name, annual: p.annual, months: p.monthTotals }; }),
      monthTotals: monthTotals, annual: annual, avgMonth: r2(annual / 12),
      items: planItems(d, year), repayAnnual: rep.annual
    };
  }

  // 沿用上一年：把上一年该成员的预算项复制到目标年（覆盖该成员目标年原有项），返回复制项数
  function copyPrevYear(d, fromYear, toYear, memberId) {
    var src = planItems(d, fromYear, memberId);
    if (!src.length) return 0;
    var list = ensurePlans(d, toYear).filter(function (it) { return it.member !== memberId; });
    var n = 0;
    src.forEach(function (it) {
      var copy = normPlanItem(d, Object.assign({}, clone(it), { id: uid() }));
      if (copy) { list.push(copy); n++; }
    });
    if (list.length) d.budgets.plans[String(toYear)] = list; else delete d.budgets.plans[String(toYear)];
    return n;
  }
  // 清空某成员某年的全部预算项
  function clearMemberYear(d, year, memberId) {
    var list = ensurePlans(d, year);
    var kept = list.filter(function (it) { return it.member !== memberId; });
    var removed = list.length - kept.length;
    if (kept.length) d.budgets.plans[String(year)] = kept; else delete d.budgets.plans[String(year)];
    return removed;
  }

  // ---------- 还款提醒（v57：每月还款日 / 每月还款金额 / 已还标记）----------
  // 每月还款日 1-31；小月没有该日时按当月最后一天
  function clampDay(v) { var n = parseInt(v, 10); return (n >= 1 && n <= 31) ? n : 1; }
  function daysInMonth(year, month) { return new Date(+year, +month, 0).getDate(); }
  function dueDayOf(year, month, day) { return Math.min(clampDay(day), daysInMonth(year, month)); }
  function isYm(v) { return typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v); }

  // 还款归属年份：合法 4 位年就用，否则回退到当前预算年（老数据兼容）
  function repayYear(d, raw) {
    var n = parseInt(raw && raw.year, 10);
    if (n >= 1900 && n <= 2999) return n;
    return (d.budgets && +d.budgets.year) || nowYear();
  }
  // 单个还款计划清洗：归属年份/名称/成员/还款日/金额/各月金额/账户/备注/已还标记 全部容错
  function normRepayment(d, raw) {
    if (!raw || typeof raw !== 'object') return null;
    var memberIds = d.members.map(function (m) { return m.id; });
    var member = memberIds.indexOf(String(raw.member)) >= 0 ? String(raw.member) : memberIds[0];
    var acc = String(raw.account || '');
    if (acc && !(d.accounts || []).some(function (a) { return a.id === acc; })) acc = '';
    var it = {
      id: raw.id ? String(raw.id) : uid(),
      year: repayYear(d, raw),
      name: String(raw.name == null ? '' : raw.name).trim().slice(0, 20) || '还款',
      member: member,
      day: clampDay(raw.day),
      mode: raw.mode === 'custom' ? 'custom' : 'fixed',
      amount: r2(Math.max(0, num(raw.amount))),
      amounts: {},
      account: acc,
      note: String(raw.note == null ? '' : raw.note).trim().slice(0, 40),
      paid: {}
    };
    if (raw.amounts && typeof raw.amounts === 'object') {
      for (var mo = 1; mo <= 12; mo++) {
        var v = r2(Math.max(0, num(raw.amounts[String(mo)] != null ? raw.amounts[String(mo)] : raw.amounts[mo])));
        if (v > 0) it.amounts[String(mo)] = v;
      }
    }
    if (raw.paid && typeof raw.paid === 'object') {
      Object.keys(raw.paid).forEach(function (k) {
        if (isYm(k) && raw.paid[k]) it.paid[k] = true;
      });
    }
    return it;
  }
  function normRepayments(d, rawList) {
    var out = [];
    if (!Array.isArray(rawList)) return out;
    rawList.forEach(function (raw) {
      var it = normRepayment(d, raw);
      if (it) out.push(it);
    });
    return out;
  }

  // 某项还款在第 m 月应还多少（custom 按各月填的金额，其余月份为 0）
  function repayMonthAmount(rep, m) {
    if (!rep) return 0;
    if (rep.mode === 'custom') return r2(Math.max(0, num((rep.amounts || {})[String(m)])));
    return r2(Math.max(0, num(rep.amount)));
  }

  // 还款列表：传 year 时只返回该年归属的还款；不传返回全部（兼容旧调用）
  function repaymentList(d, year) {
    var list = (d.repayments || []).slice();
    if (year == null || year === '') return list;
    var y = +year;
    return list.filter(function (r) { return repayYear(d, r) === y; });
  }
  function findRepayment(d, id) {
    var list = d.repayments || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function addRepayment(d, raw) {
    if (!Array.isArray(d.repayments)) d.repayments = [];
    var it = normRepayment(d, raw);
    if (!it) return null;
    d.repayments.push(it);
    return it;
  }
  function updateRepayment(d, id, patch) {
    var list = d.repayments || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) {
      var merged = Object.assign({}, list[i], patch || {}, { id: list[i].id });
      var it = normRepayment(d, merged);
      if (!it) return null;
      if (!patch || !('paid' in patch)) it.paid = Object.assign({}, list[i].paid || {});
      list[i] = it;
      return it;
    }
    return null;
  }
  function delRepayment(d, id) {
    var list = d.repayments || [];
    var kept = list.filter(function (it) { return it.id !== id; });
    if (kept.length === list.length) return false;
    d.repayments = kept;
    return true;
  }
  // 标记 / 取消某月已还；返回操作后的已还状态（找不到返回 null）
  function setRepaid(d, id, ym, on) {
    if (!isYm(ym)) return null;
    var rep = findRepayment(d, id);
    if (!rep) return null;
    if (!rep.paid) rep.paid = {};
    if (on) rep.paid[ym] = true; else delete rep.paid[ym];
    return !!on;
  }
  function toggleRepaid(d, id, ym) {
    var rep = findRepayment(d, id);
    if (!rep) return null;
    return setRepaid(d, id, ym, !(rep.paid && rep.paid[ym]));
  }

  // 年度还款计划：12 个月每月合计 + 逐笔到期明细（日期/金额/是否已还）+ 成员分摊
  function repaymentPlan(d, year, memberId) {
    year = +year || nowYear();
    var reps = repaymentList(d, year).filter(function (r) { return !memberId || r.member === memberId; });
    var byMember = d.members.map(function (m) {
      return { id: m.id, name: m.name, annual: 0, count: 0, paidAnnual: 0, paidCount: 0, itemCount: 0, months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
    });
    var mapM = {}; byMember.forEach(function (p) { mapM[p.id] = p; });
    var months = [];
    for (var i = 0; i < 12; i++) months.push({ m: i + 1, total: 0, count: 0, paidTotal: 0, paidCount: 0, items: [] });
    var items = [], annual = 0, count = 0, paidAnnual = 0, paidCount = 0, itemCount = 0;
    reps.forEach(function (rep) {
      var rmonths = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], total = 0, n = 0, pMonths = 0, pSum = 0;
      for (var m = 1; m <= 12; m++) {
        var amt = repayMonthAmount(rep, m);
        if (amt <= 0) continue;
        var ym = year + '-' + pad(m);
        var dd = dueDayOf(year, m, rep.day);
        var paid = !!(rep.paid && rep.paid[ym]);
        var mo = months[m - 1];
        rmonths[m - 1] = amt; total = r2(total + amt); n++;
        mo.total = r2(mo.total + amt); mo.count++;
        mo.items.push({
          repId: rep.id, name: rep.name, member: rep.member, memberName: memberName(d, rep.member),
          day: dd, wantDay: rep.day, date: year + '-' + pad(m) + '-' + pad(dd), ym: ym,
          amount: amt, paid: paid, note: rep.note, account: rep.account
        });
        if (paid) {
          pMonths++; pSum = r2(pSum + amt);
          mo.paidTotal = r2(mo.paidTotal + amt); mo.paidCount++;
          paidAnnual = r2(paidAnnual + amt); paidCount++;
        }
      }
      var p = mapM[rep.member] || mapM[d.members[0].id];
      if (p) {
        p.annual = r2(p.annual + total); p.count += n;
        p.paidAnnual = r2(p.paidAnnual + pSum); p.paidCount += pMonths;
        if (n > 0) p.itemCount++;
        for (var pk = 0; pk < 12; pk++) if (rmonths[pk] > 0) p.months[pk] = r2(p.months[pk] + rmonths[pk]);
      }
      annual = r2(annual + total); count += n;
      if (n > 0) itemCount++;
      items.push({
        id: rep.id, name: rep.name, member: rep.member, day: rep.day, mode: rep.mode,
        amount: rep.amount, amounts: rep.amounts, account: rep.account, note: rep.note,
        months: rmonths, total: total, count: n, paidMonths: pMonths, paidTotal: pSum, paid: rep.paid
      });
    });
    months.forEach(function (mo) {
      mo.items.sort(function (a, b) { return a.day - b.day || (a.name < b.name ? -1 : (a.name > b.name ? 1 : 0)); });
    });
    return {
      year: year, items: items, byMember: byMember, months: months,
      monthTotals: months.map(function (mo) { return mo.total; }),
      annual: annual, count: count, itemCount: itemCount,
      paidAnnual: paidAnnual, paidCount: paidCount,
      unpaidAnnual: r2(annual - paidAnnual), unpaidCount: count - paidCount,
      avgMonth: r2(annual / 12)
    };
  }

  // 距今天最近的下一次未还还款（含当月已过还款日但未标记已还的）；最多返回 limit 笔
  // v59：传 year 时只在该年归属的还款里找、且只扫当年 1-12 月（不跨到下一年）；
  //      不传 year 时保持旧行为（跨 24 个月），兼容旧调用。
  function repaymentUpcoming(d, fromDate, limit, memberId, year) {
    var scoped = (year != null && year !== '');
    var y = scoped ? +year : 0;
    var base = normalizeDate(fromDate) || today();
    // 查看的不是当前年时，以该年 1 月 1 日为基准，避免历史年份到期日被当作"已过"全部过滤
    if (scoped && +base.slice(0, 4) !== y) base = y + '-01-01';
    limit = limit || 3;
    var by = +base.slice(0, 4), bm = +base.slice(5, 7);
    var reps = (scoped ? repaymentList(d, y) : (d.repayments || []).slice())
      .filter(function (r) { return !memberId || r.member === memberId; });
    var out = [];
    if (!reps.length) return out;
    var startM = scoped ? (by === y ? bm : 1) : bm;
    var steps = scoped ? (13 - startM) : 24;
    for (var k = 0; k < steps && out.length < limit; k++) {
      var yy = scoped ? y : (by + Math.floor((bm - 1 + k) / 12));
      var mm = scoped ? (startM + k) : (((bm - 1 + k) % 12) + 1);
      var ym = yy + '-' + pad(mm);
      for (var i = 0; i < reps.length; i++) {
        var rep = reps[i];
        var amt = repayMonthAmount(rep, mm);
        if (amt <= 0) continue;
        if (rep.paid && rep.paid[ym]) continue;
        var dd = dueDayOf(yy, mm, rep.day);
        var date = yy + '-' + pad(mm) + '-' + pad(dd);
        if (k > 0 && date < base) continue;
        var diff = dayDiff(base, date);
        out.push({
          repId: rep.id, name: rep.name, member: rep.member, memberName: memberName(d, rep.member),
          ym: ym, date: date, day: dd, amount: amt, daysLeft: diff, overdue: diff < 0, note: rep.note
        });
      }
    }
    out.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
    });
    return out.slice(0, limit);
  }
  function dayDiff(from, to) {
    var a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
    var b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
    return Math.round((b - a) / 86400000);
  }

  // ---------- CRUD ----------
  function normOneTxn(d, t) {
    var type = (t.type === 'income' || t.type === 'transfer') ? t.type : 'expense';
    var amount = Math.abs(num(t.amount));
    if (type === 'transfer' && t.toAccount === t.account) type = 'expense';
    var member = (t.member && d.members && d.members.some(function (m) { return m.id === t.member; }))
      ? t.member : (d.members && d.members[0] ? d.members[0].id : '');
    var rec = {
      id: t.id || uid(), type: type, amount: amount,
      cat: type === 'transfer' ? 'transfer' : String(t.cat || (type === 'income' ? 'other_i' : 'other_e')),
      member: member,
      account: String(t.account || (d.accounts[0] || {}).id || ''),
      toAccount: type === 'transfer' ? String(t.toAccount || '') : '',
      date: normalizeDate(t.date) || today(), note: String(t.note || '')
    };
    if (t.recurringKey) rec.recurringKey = String(t.recurringKey);
    return rec;
  }
  function addTxn(d, t) {
    var rec = normOneTxn(d, t);
    d.txns.push(rec);
    return rec;
  }
  function updateTxn(d, id, patch) {
    for (var i = 0; i < d.txns.length; i++) if (d.txns[i].id === id) {
      var merged = Object.assign({}, d.txns[i], patch);
      d.txns[i] = normOneTxn(d, merged);
      return d.txns[i];
    }
    return null;
  }
  function delTxn(d, id) {
    var before = d.txns.length;
    d.txns = d.txns.filter(function (t) { return t.id !== id; });
    return d.txns.length < before;
  }
  function addAccount(d, a) {
    var rec = { id: uid(), name: String(a.name || '新账户').trim(), type: a.type || '其他', init: num(a.init) };
    d.accounts.push(rec); return rec;
  }
  function delAccount(d, id) {
    if (d.accounts.length <= 1) return false;
    if (d.txns.some(function (t) { return t.account === id || t.toAccount === id; })) return false;
    // 还款提醒里引用的扣款账户一并清掉，避免残留未知账户
    (d.repayments || []).forEach(function (r) { if (r.account === id) r.account = ''; });
    d.accounts = d.accounts.filter(function (a) { return a.id !== id; }); return true;
  }

  // ---------- 统计 ----------
  function inRange(date, from, to) {
    return (!from || date >= from) && (!to || date <= to);
  }
  // 汇总：返回 {income, expense, net, count}；转账不计收支；opt.member 可按成员过滤
  function sum(d, opt) {
    opt = opt || {};
    var from = opt.from || '', to = opt.to || '';
    var r = { income: 0, expense: 0, net: 0, count: 0 };
    d.txns.forEach(function (t) {
      if (!inRange(t.date, from, to)) return;
      if (opt.type && t.type !== opt.type) return;
      if (opt.cat && t.cat !== opt.cat) return;
      if (opt.account && t.account !== opt.account) return;
      if (opt.member && t.member !== opt.member) return;
      r.count++;
      if (t.type === 'income') r.income = r2(r.income + t.amount);
      else if (t.type === 'expense') r.expense = r2(r.expense + t.amount);
    });
    r.net = r2(r.income - r.expense);
    return r;
  }
  function yearSum(d, year, memberId) { return sum(d, { from: year + '-01-01', to: year + '-12-31', member: memberId || '' }); }
  function monthSum(d, ym, memberId) { return sum(d, { from: ym + '-01', to: ym + '-31', member: memberId || '' }); }

  // 分类排行：{list:[{id,name,amount,pct,color}], total}
  function catRank(d, type, from, to, memberId) {
    var map = {}, total = 0;
    d.txns.forEach(function (t) {
      if (t.type !== type || !inRange(t.date, from, to)) return;
      if (memberId && t.member !== memberId) return;
      map[t.cat] = (map[t.cat] || 0) + t.amount;
      total += t.amount;
    });
    var list = Object.keys(map).map(function (id) {
      return { id: id, name: catName(d, type, id), amount: r2(map[id]),
        pct: total > 0 ? Math.round(map[id] / total * 1000) / 10 : 0, color: colorOf(d, type, id) };
    });
    list.sort(function (a, b) { return b.amount - a.amount; });
    return { list: list, total: r2(total) };
  }

  // 12 个月趋势
  function monthlyTrend(d, year) {
    var out = [];
    for (var m = 1; m <= 12; m++) {
      var ym = year + '-' + pad(m);
      var s = monthSum(d, ym);
      out.push({ m: m, ym: ym, income: s.income, expense: s.expense, net: s.net });
    }
    return out;
  }

  // 某月每日收支
  function dailySum(d, ym) {
    var map = {};
    d.txns.forEach(function (t) {
      if (t.date.indexOf(ym) !== 0 || t.type === 'transfer') return;
      var day = t.date.slice(8, 10);
      if (!map[day]) map[day] = { income: 0, expense: 0 };
      map[day][t.type] = r2(map[day][t.type] + t.amount);
    });
    return map;
  }

  // 预算执行：年度合计（12个月之和）/ 当月预算（按当前月份）/ 按分类年度
  // memberId 传空 = 合并全家
  // v57：还款并入预算与已用（已还标记），byCat 追加「还款」行（已还 / 应还）
  function budgetProgress(d, year, memberId) {
    var from = year + '-01-01', to = year + '-12-31';
    function inM(t) { return !memberId || t.member === memberId; }
    var grid = memberId ? budgetGrid(d, year, memberId) : budgetMerge(d, year);
    var rep = repaymentPlan(d, year, memberId || '');
    var txnUsed = 0;
    d.txns.forEach(function (t) {
      if (t.type === 'expense' && inRange(t.date, from, to) && inM(t)) txnUsed = r2(txnUsed + t.amount);
    });
    var used = r2(txnUsed + rep.paidAnnual);
    var now = new Date(), curYm = now.getFullYear() + '-' + pad(now.getMonth() + 1);
    var monthly = grid.monthTotals[now.getMonth()] || 0;
    var monthTxn = 0, monthRepaid = 0;
    if (now.getFullYear() === +year) {
      d.txns.forEach(function (t) {
        if (t.type === 'expense' && t.date.slice(0, 7) === curYm && inM(t)) monthTxn = r2(monthTxn + t.amount);
      });
      var curMo = rep.months[now.getMonth()];
      if (curMo) monthRepaid = curMo.paidTotal;
    }
    var monthUsed = r2(monthTxn + monthRepaid);
    var annual = grid.annual;
    var byCat = grid.rows.filter(function (r) { return r.id !== REPAY_ROW_ID; }).map(function (r) {
      var spent = 0;
      d.txns.forEach(function (t) {
        if (t.type === 'expense' && t.cat === r.id && inRange(t.date, from, to) && inM(t)) spent = r2(spent + t.amount);
      });
      return { id: r.id, name: r.name, budget: r.total, spent: spent,
        pct: r.total > 0 ? Math.round(spent / r.total * 1000) / 10 : 0, color: colorOf(d, 'expense', r.id) };
    }).filter(function (x) { return x.budget > 0 || x.spent > 0; });
    if (rep.annual > 0) {
      byCat.push({ id: REPAY_ROW_ID, name: '还款', budget: rep.annual, spent: rep.paidAnnual,
        pct: Math.round(rep.paidAnnual / rep.annual * 1000) / 10, color: colorOf(d, 'expense', REPAY_ROW_ID) });
    }
    byCat.sort(function (a, b) { return b.spent - a.spent; });
    return {
      year: year, memberId: memberId || '',
      annual: annual, used: used,
      annualPct: annual > 0 ? Math.round(used / annual * 1000) / 10 : 0,
      remain: r2(annual - used),
      monthly: monthly, monthUsed: monthUsed, curYm: curYm,
      monthPct: monthly > 0 ? Math.round(monthUsed / monthly * 1000) / 10 : 0,
      byCat: byCat,
      txnUsed: txnUsed, repayAnnual: rep.annual, repayPaid: rep.paidAnnual,
      repayMonthly: (rep.months[now.getMonth()] || {}).total || 0, repayMonthPaid: monthRepaid
    };
  }

  // 账户余额：期初 + 收入 - 支出；转账转出 - / 转入 +
  function accountBalances(d) {
    var map = {};
    d.accounts.forEach(function (a) { map[a.id] = num(a.init); });
    d.txns.forEach(function (t) {
      if (t.type === 'income') map[t.account] = r2((map[t.account] || 0) + t.amount);
      else if (t.type === 'expense') map[t.account] = r2((map[t.account] || 0) - t.amount);
      else if (t.type === 'transfer') {
        map[t.account] = r2((map[t.account] || 0) - t.amount);
        if (t.toAccount) map[t.toAccount] = r2((map[t.toAccount] || 0) + t.amount);
      }
    });
    var list = d.accounts.map(function (a) {
      return { id: a.id, name: a.name, type: a.type, init: num(a.init), balance: r2(map[a.id] || 0) };
    });
    var total = list.reduce(function (s, a) { return s + a.balance; }, 0);
    return { list: list, total: r2(total) };
  }

  // 周期记账：展开某年内的虚拟流水（不写回 txns，由调用方决定是否落库）
  function recurringFor(d, year) {
    var out = [];
    d.recurring.forEach(function (r) {
      for (var m = 1; m <= 12; m++) {
        var ym = year + '-' + pad(m);
        var date = ym + '-' + pad(r.day);
        out.push({ id: 'r_' + r.id + '_' + ym, type: r.type, amount: r.amount,
          cat: r.cat, member: r.member || '', account: r.account, toAccount: '', date: date, note: (r.note || '周期'), recurring: true });
      }
    });
    return out;
  }
  function materializeRecurring(d, year, from, to) {
    var added = 0;
    recurringFor(d, year).forEach(function (r) {
      if (!inRange(r.date, from, to)) return;
      if (d.txns.some(function (t) { return t.recurringKey === r.id; })) return;
      var rec = normOneTxn(d, r);
      rec.recurringKey = r.id;
      d.txns.push(rec); added++;
    });
    return added;
  }

  // ---------- CSV ----------
  function csvEscape(v) {
    var s = String(v == null ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csvExport(d) {
    var typeName = { expense: '支出', income: '收入', transfer: '转账' };
    var lines = ['日期,类型,成员,分类,金额,账户,转入账户,备注'];
    var sorted = d.txns.slice().sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
    sorted.forEach(function (t) {
      lines.push([t.date, typeName[t.type] || '支出', memberName(d, t.member),
        t.type === 'transfer' ? '转账' : catName(d, t.type, t.cat),
        t.amount, accountName(d, t.account), t.toAccount ? accountName(d, t.toAccount) : '', t.note]
        .map(csvEscape).join(','));
    });
    return lines.join('\r\n');
  }
  // 简易 CSV 解析（支持引号包裹/转义；按表头映射）
  function parseCsv(text) {
    var rows = [], row = [], cur = '', q = false;
    text = String(text || '').replace(/^\uFEFF/, '');
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += ch;
      } else {
        if (ch === '"') q = true;
        else if (ch === ',') { row.push(cur); cur = ''; }
        else if (ch === '\r') {}
        else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
        else cur += ch;
      }
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
  }
  function csvImport(d, text) {
    var rows = parseCsv(text);
    if (!rows.length) return { added: 0, error: '文件为空' };
    var head = rows[0].map(function (x) { return String(x).trim(); });
    function idx(names) { for (var i = 0; i < names.length; i++) { var p = head.indexOf(names[i]); if (p >= 0) return p; } return -1; }
    var cDate = idx(['日期', 'date']), cType = idx(['类型', 'type']), cCat = idx(['分类', 'category', 'cat']),
      cAmt = idx(['金额', 'amount']), cAcc = idx(['账户', 'account']), cTo = idx(['转入账户', 'toAccount']),
      cNote = idx(['备注', 'note']), cMem = idx(['成员', 'member']);
    if (cAmt < 0 || cDate < 0) return { added: 0, error: '缺少「日期」或「金额」列' };
    var typeMap = { '支出': 'expense', '收入': 'income', '转账': 'transfer', expense: 'expense', income: 'income', transfer: 'transfer' };
    var catMap = {};
    allCats(d, 'expense').concat(allCats(d, 'income')).forEach(function (c) { catMap[c.name] = c.id; });
    function findAccount(name) {
      name = String(name || '').trim();
      for (var i = 0; i < d.accounts.length; i++) if (d.accounts[i].name === name) return d.accounts[i].id;
      if (name) { var a = addAccount(d, { name: name, type: '其他' }); return a.id; }
      return d.accounts[0].id;
    }
    function findMember(name) {
      name = String(name || '').trim();
      for (var i = 0; i < d.members.length; i++) if (d.members[i].name === name) return d.members[i].id;
      return d.members[0].id;
    }
    var added = 0;
    rows.slice(1).forEach(function (r) {
      var amount = num(r[cAmt]);
      if (!amount) return;
      var tRaw = cType >= 0 ? String(r[cType] || '').trim() : '支出';
      var type = typeMap[tRaw] || 'expense';
      var acc = cAcc >= 0 ? findAccount(r[cAcc]) : d.accounts[0].id;
      var catRaw = cCat >= 0 ? String(r[cCat] || '').trim() : '';
      var catId = catMap[catRaw] || (type === 'income' ? 'other_i' : 'other_e');
      var memberId = cMem >= 0 ? findMember(r[cMem]) : d.members[0].id;
      addTxn(d, { type: type, amount: amount, cat: catId, member: memberId, account: acc,
        toAccount: cTo >= 0 ? findAccount(r[cTo]) : '', date: r[cDate], note: cNote >= 0 ? r[cNote] : '' });
      added++;
    });
    return { added: added };
  }

  function fmt(n) {
    n = num(n);
    return n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  return {
    KEY: KEY, CATEGORIES: CATEGORIES, DEFAULT_MEMBERS: DEFAULT_MEMBERS, ACCOUNT_TYPES: ACCOUNT_TYPES, CAT_COLOR: CAT_COLOR,
    blank: blank, norm: norm, num: num, uid: uid, today: today, pad: pad, normalizeDate: normalizeDate,
    memberName: memberName, renameMember: renameMember,
    allCats: allCats, catName: catName, colorOf: colorOf, accountName: accountName,
    addCat: addCat, updateCat: updateCat, delCat: delCat, addCustomCat: addCustomCat, delCustomCat: delCustomCat,
    MODES: MODES, REPAY_ROW_ID: REPAY_ROW_ID, itemPlan: itemPlan, planItems: planItems, memberPlan: memberPlan, budgetPlan: budgetPlan,
    addBudgetItem: addBudgetItem, updateBudgetItem: updateBudgetItem, delBudgetItem: delBudgetItem,
    getBudget: getBudget, setBudget: setBudget, budgetGrid: budgetGrid, budgetMerge: budgetMerge,
    copyPrevYear: copyPrevYear, clearMemberYear: clearMemberYear,
    clampDay: clampDay, daysInMonth: daysInMonth, dueDayOf: dueDayOf,
    normRepayment: normRepayment, repaymentList: repaymentList,
    addRepayment: addRepayment, updateRepayment: updateRepayment, delRepayment: delRepayment,
    setRepaid: setRepaid, toggleRepaid: toggleRepaid, repayMonthAmount: repayMonthAmount,
    repaymentPlan: repaymentPlan, repaymentUpcoming: repaymentUpcoming,
    addTxn: addTxn, updateTxn: updateTxn, delTxn: delTxn,
    addAccount: addAccount, delAccount: delAccount,
    sum: sum, yearSum: yearSum, monthSum: monthSum, catRank: catRank, monthlyTrend: monthlyTrend,
    dailySum: dailySum, budgetProgress: budgetProgress, accountBalances: accountBalances,
    recurringFor: recurringFor, materializeRecurring: materializeRecurring,
    csvExport: csvExport, csvImport: csvImport, parseCsv: parseCsv, fmt: fmt
  };
});
