/* 统侨科工作台 · 家庭账本核心逻辑 v53
 * 纯数据层：成员 / 分类 / 账户 / 流水 / 按月×分类预算 / 周期记账 / 统计 / CSV。
 * 不依赖 DOM，可被 Node 直接 require 做单测；浏览器挂到 window.TQFamFinCore。
 * 日期统一 YYYY-MM-DD；金额以元为单位的数字，展示层再格式化。
 * v53 预算结构：budgets.byYear[year][memberId][month(1-12)][catId] = 金额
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
      // 按月×分类预算：byYear[year][memberId][month 1..12][catId] = 金额
      budgets: { year: nowYear(), byYear: {} },
      recurring: []
    };
  }

  // 清洗预算 byYear：只保留合法月份 / 现有支出分类 / 正数金额
  function normByYear(raw, catIds, members) {
    var out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).forEach(function (yk) {
      if (!/^\d{4}$/.test(yk)) return;
      var yr = raw[yk]; if (!yr || typeof yr !== 'object') return;
      var outYr = {};
      members.forEach(function (m) {
        var mm = yr[m.id]; if (!mm || typeof mm !== 'object') return;
        var outMm = {};
        for (var mo = 1; mo <= 12; mo++) {
          var cell = mm[String(mo)];
          if (!cell || typeof cell !== 'object') continue;
          var outCell = {};
          Object.keys(cell).forEach(function (cid) {
            if (catIds.indexOf(cid) < 0) return;
            var v = num(cell[cid]);
            if (v > 0) outCell[cid] = v;
          });
          if (Object.keys(outCell).length) outMm[String(mo)] = outCell;
        }
        if (Object.keys(outMm).length) outYr[m.id] = outMm;
      });
      if (Object.keys(outYr).length) out[yk] = outYr;
    });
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

    // 预算
    var memberIds = b.members.map(function (m) { return m.id; });
    var catIds = b.cats.expense.map(function (c) { return c.id; });
    b.budgets.year = (d.budgets && +d.budgets.year) || nowYear();
    if (d.budgets && d.budgets.byYear && typeof d.budgets.byYear === 'object') {
      b.budgets.byYear = normByYear(d.budgets.byYear, catIds, b.members);
    } else if (d.budgets && typeof d.budgets === 'object' && d.budgets.byCat && typeof d.budgets.byCat === 'object') {
      // 旧版（年度分类预算）：按 12 个月平分迁到第一位成员
      var lg = d.budgets.byCat, cell = {};
      Object.keys(lg).forEach(function (cid) {
        if (catIds.indexOf(cid) < 0) return;
        var v = r2(num(lg[cid]) / 12);
        if (v > 0) cell[cid] = v;
      });
      if (Object.keys(cell).length) {
        var yr = {};
        var mm = {};
        for (var m = 1; m <= 12; m++) mm[String(m)] = clone(cell);
        yr[memberIds[0]] = mm;
        b.budgets.byYear[String(b.budgets.year)] = yr;
      }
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
    // 清掉预算里引用该分类的格子
    Object.keys(d.budgets.byYear || {}).forEach(function (yk) {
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

  // ---------- 预算（年 × 成员 × 月 × 分类）----------
  function ensureMemberBudget(d, year, memberId) {
    var yk = String(year);
    if (!d.budgets.byYear) d.budgets.byYear = {};
    if (!d.budgets.byYear[yk]) d.budgets.byYear[yk] = {};
    if (!d.budgets.byYear[yk][memberId]) d.budgets.byYear[yk][memberId] = {};
    return d.budgets.byYear[yk][memberId];
  }
  function getBudget(d, year, memberId, month, catId) {
    var yr = (d.budgets.byYear || {})[String(year)] || {};
    var mm = yr[memberId] || {};
    var cell = mm[String(month)] || {};
    return num(cell[catId]);
  }
  function setBudget(d, year, memberId, month, catId, amount) {
    var mm = ensureMemberBudget(d, year, memberId);
    var mk = String(month);
    var v = r2(Math.max(0, num(amount)));
    if (!mm[mk]) mm[mk] = {};
    if (v > 0) mm[mk][catId] = v; else delete mm[mk][catId];
    if (!Object.keys(mm[mk]).length) delete mm[mk];
  }
  // 某成员某年的预算网格：rows=分类×12月, monthTotals, annual, avgMonth
  function budgetGrid(d, year, memberId) {
    var cats = allCats(d, 'expense');
    var yr = (d.budgets.byYear || {})[String(year)] || {};
    var mm = yr[memberId] || {};
    var rows = cats.map(function (c) {
      var cells = [], total = 0;
      for (var m = 1; m <= 12; m++) {
        var v = num((mm[String(m)] || {})[c.id]);
        cells.push(v);
        total = r2(total + v);
      }
      return { id: c.id, name: c.name, cells: cells, total: total };
    });
    var monthTotals = [], annual = 0;
    for (var m2 = 0; m2 < 12; m2++) {
      var t = 0;
      rows.forEach(function (r) { t = r2(t + r.cells[m2]); });
      monthTotals.push(t);
      annual = r2(annual + t);
    }
    return { year: year, memberId: memberId, rows: rows, monthTotals: monthTotals, annual: annual, avgMonth: r2(annual / 12) };
  }
  // 两人合并：rows 带 byMember，perMember 带各自全年
  function budgetMerge(d, year) {
    var cats = allCats(d, 'expense');
    var per = d.members.map(function (m) {
      var g = budgetGrid(d, year, m.id);
      return { id: m.id, name: m.name, annual: g.annual, monthTotals: g.monthTotals, grid: g };
    });
    var rows = cats.map(function (c, ci) {
      var byMember = {}, total = 0, months = [];
      per.forEach(function (p) {
        var v = p.grid.rows[ci].total;
        byMember[p.id] = v;
        total = r2(total + v);
      });
      for (var m = 0; m < 12; m++) {
        var mt = 0;
        per.forEach(function (p) { mt = r2(mt + p.grid.rows[ci].cells[m]); });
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
      monthTotals: monthTotals, annual: annual, avgMonth: r2(annual / 12)
    };
  }
  // 把某月的预算复制到全年（覆盖全年）
  function copyMonthToYear(d, year, memberId, fromMonth) {
    var mm = ensureMemberBudget(d, year, memberId);
    var src = clone(mm[String(fromMonth)] || {});
    var n = 0;
    for (var m = 1; m <= 12; m++) {
      if (Object.keys(src).length) { mm[String(m)] = clone(src); n++; }
      else delete mm[String(m)];
    }
    return n;
  }
  // 把上一年的预算复制到该年（覆盖该年该成员）
  function copyPrevYear(d, fromYear, toYear, memberId) {
    var yk = String(fromYear);
    var prev = ((d.budgets.byYear || {})[yk] || {})[memberId];
    if (!prev) return 0;
    var n = 0, has = false;
    for (var m = 1; m <= 12; m++) {
      var cell = clone(prev[String(m)] || {});
      setBudgetClean(d, toYear, memberId, m, cell);
      if (Object.keys(cell).length) has = true;
      if (Object.keys(cell).length) n++;
    }
    return has ? n : 0;
  }
  function setBudgetClean(d, year, memberId, month, cell) {
    var mm = ensureMemberBudget(d, year, memberId);
    var mk = String(month);
    var out = {};
    Object.keys(cell || {}).forEach(function (cid) {
      var v = r2(Math.max(0, num(cell[cid])));
      if (v > 0 && d.cats.expense.some(function (c) { return c.id === cid; })) out[cid] = v;
    });
    if (Object.keys(out).length) mm[mk] = out; else delete mm[mk];
  }
  function clearMemberYear(d, year, memberId) {
    var yk = String(year);
    if (d.budgets.byYear && d.budgets.byYear[yk]) delete d.budgets.byYear[yk][memberId];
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
  function budgetProgress(d, year, memberId) {
    var from = year + '-01-01', to = year + '-12-31';
    function inM(t) { return !memberId || t.member === memberId; }
    var grid = memberId ? budgetGrid(d, year, memberId) : budgetMerge(d, year);
    var used = 0;
    d.txns.forEach(function (t) {
      if (t.type === 'expense' && inRange(t.date, from, to) && inM(t)) used = r2(used + t.amount);
    });
    var now = new Date(), curYm = now.getFullYear() + '-' + pad(now.getMonth() + 1);
    var monthly = grid.monthTotals[now.getMonth()] || 0;
    var monthUsed = 0;
    if (now.getFullYear() === +year) {
      d.txns.forEach(function (t) {
        if (t.type === 'expense' && t.date.slice(0, 7) === curYm && inM(t)) monthUsed = r2(monthUsed + t.amount);
      });
    }
    var annual = grid.annual;
    var byCat = grid.rows.map(function (r) {
      var spent = 0;
      d.txns.forEach(function (t) {
        if (t.type === 'expense' && t.cat === r.id && inRange(t.date, from, to) && inM(t)) spent = r2(spent + t.amount);
      });
      return { id: r.id, name: r.name, budget: r.total, spent: spent,
        pct: r.total > 0 ? Math.round(spent / r.total * 1000) / 10 : 0, color: colorOf(d, 'expense', r.id) };
    }).filter(function (x) { return x.budget > 0 || x.spent > 0; });
    byCat.sort(function (a, b) { return b.spent - a.spent; });
    return {
      year: year, memberId: memberId || '',
      annual: annual, used: used,
      annualPct: annual > 0 ? Math.round(used / annual * 1000) / 10 : 0,
      remain: r2(annual - used),
      monthly: monthly, monthUsed: monthUsed, curYm: curYm,
      monthPct: monthly > 0 ? Math.round(monthUsed / monthly * 1000) / 10 : 0,
      byCat: byCat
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
    getBudget: getBudget, setBudget: setBudget, budgetGrid: budgetGrid, budgetMerge: budgetMerge,
    copyMonthToYear: copyMonthToYear, copyPrevYear: copyPrevYear, clearMemberYear: clearMemberYear,
    addTxn: addTxn, updateTxn: updateTxn, delTxn: delTxn,
    addAccount: addAccount, delAccount: delAccount,
    sum: sum, yearSum: yearSum, monthSum: monthSum, catRank: catRank, monthlyTrend: monthlyTrend,
    dailySum: dailySum, budgetProgress: budgetProgress, accountBalances: accountBalances,
    recurringFor: recurringFor, materializeRecurring: materializeRecurring,
    csvExport: csvExport, csvImport: csvImport, parseCsv: parseCsv, fmt: fmt
  };
});
