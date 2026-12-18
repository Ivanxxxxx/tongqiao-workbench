/* 统侨科工作台 · 家庭账本核心逻辑 v52
 * 纯数据层：账户 / 分类 / 流水 / 预算 / 周期记账 / 统计 / CSV。
 * 不依赖 DOM，可被 Node 直接 require 做单测；浏览器挂到 window.TQFamFinCore。
 * 日期统一 YYYY-MM-DD；金额以元为单位的数字，展示层再格式化。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.TQFamFinCore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var KEY = 'tq_famfin_v1';

  // 内置分类字典（可按习惯增补；id 稳定，改名不影响历史流水）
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
      version: 1,
      accounts: [
        { id: 'a_cash', name: '现金', type: '现金', init: 0 },
        { id: 'a_bank', name: '银行卡', type: '银行卡', init: 0 },
        { id: 'a_alipay', name: '支付宝', type: '支付宝', init: 0 },
        { id: 'a_wechat', name: '微信', type: '微信', init: 0 }
      ],
      txns: [],
      budgets: { year: nowYear(), annual: 0, monthly: 0, byCat: {} },
      recurring: [],
      customCats: { expense: [], income: [] }
    };
  }

  // 归一化：容错老数据 / 外部导入
  function norm(d) {
    var b = blank();
    if (!d || typeof d !== 'object') return b;
    b.accounts = Array.isArray(d.accounts) && d.accounts.length ? d.accounts.map(function (a) {
      return { id: a.id || uid(), name: String(a.name || '账户'), type: a.type || '其他', init: num(a.init) };
    }) : b.accounts;
    b.txns = Array.isArray(d.txns) ? d.txns.map(function (t) {
      var type = (t.type === 'income' || t.type === 'transfer') ? t.type : 'expense';
      return {
        id: t.id || uid(), type: type, amount: num(t.amount),
        cat: String(t.cat || (type === 'income' ? 'other_i' : 'other_e')),
        account: String(t.account || b.accounts[0].id),
        toAccount: t.toAccount ? String(t.toAccount) : '',
        date: normalizeDate(t.date) || today(),
        note: String(t.note || '')
      };
    }) : [];
    if (d.budgets && typeof d.budgets === 'object') {
      b.budgets.year = +d.budgets.year || nowYear();
      b.budgets.annual = num(d.budgets.annual);
      b.budgets.monthly = num(d.budgets.monthly);
      b.budgets.byCat = (d.budgets.byCat && typeof d.budgets.byCat === 'object') ? d.budgets.byCat : {};
    }
    b.recurring = Array.isArray(d.recurring) ? d.recurring.map(function (r) {
      return {
        id: r.id || uid(), type: (r.type === 'income') ? 'income' : 'expense',
        amount: num(r.amount), cat: String(r.cat || 'food'),
        account: String(r.account || b.accounts[0].id), day: Math.max(1, Math.min(28, +r.day || 1)),
        note: String(r.note || '')
      };
    }) : [];
    if (d.customCats && typeof d.customCats === 'object') {
      b.customCats.expense = Array.isArray(d.customCats.expense) ? d.customCats.expense.filter(isCat) : [];
      b.customCats.income = Array.isArray(d.customCats.income) ? d.customCats.income.filter(isCat) : [];
    }
    return b;
  }
  function isCat(c) { return c && c.id && c.name; }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? Math.round(n * 100) / 100 : 0; }

  function allCats(d, type) {
    var base = CATEGORIES[type] || (type === 'income' ? CATEGORIES.income : []);
    return base.concat((d.customCats && d.customCats[type]) || []);
  }
  function catName(d, type, id) {
    var list = allCats(d, type);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name;
    return type === 'income' ? '其他' : '其他';
  }
  function colorOf(d, type, id) { return CAT_COLOR[id] || (type === 'income' ? '#3f9e78' : '#a08b70'); }
  function accountName(d, id) {
    for (var i = 0; i < d.accounts.length; i++) if (d.accounts[i].id === id) return d.accounts[i].name;
    return '未知账户';
  }

  // ---------- CRUD ----------
  function addTxn(d, t) {
    var rec = normOneTxn(d, t);
    d.txns.push(rec);
    return rec;
  }
  function normOneTxn(d, t) {
    var type = (t.type === 'income' || t.type === 'transfer') ? t.type : 'expense';
    var amount = Math.abs(num(t.amount));
    if (type === 'transfer' && t.toAccount === t.account) type = 'expense'; // 同账户转账无意义，降级为支出
    return {
      id: t.id || uid(), type: type, amount: amount,
      cat: type === 'transfer' ? 'transfer' : String(t.cat || (type === 'income' ? 'other_i' : 'other_e')),
      account: String(t.account || (d.accounts[0] || {}).id || ''),
      toAccount: type === 'transfer' ? String(t.toAccount || '') : '',
      date: normalizeDate(t.date) || today(), note: String(t.note || '')
    };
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
    if (d.accounts.length <= 1) return false; // 至少留一个
    if (d.txns.some(function (t) { return t.account === id || t.toAccount === id; })) return false; // 有流水不让删
    d.accounts = d.accounts.filter(function (a) { return a.id !== id; }); return true;
  }
  function addCustomCat(d, type, name) {
    name = String(name || '').trim();
    if (!name) return null;
    var id = 'c_' + type + '_' + Math.random().toString(36).slice(2, 7);
    d.customCats[type].push({ id: id, name: name }); return id;
  }
  function delCustomCat(d, type, id) {
    if (d.txns.some(function (t) { return t.cat === id; })) return false;
    d.customCats[type] = d.customCats[type].filter(function (c) { return c.id !== id; }); return true;
  }

  // ---------- 统计 ----------
  function inRange(date, from, to) {
    return (!from || date >= from) && (!to || date <= to);
  }
  // 汇总：返回 {income, expense, net, count}；转账不计收支
  function sum(d, opt) {
    opt = opt || {};
    var from = opt.from || '', to = opt.to || '';
    var r = { income: 0, expense: 0, net: 0, count: 0 };
    d.txns.forEach(function (t) {
      if (!inRange(t.date, from, to)) return;
      if (opt.type && t.type !== opt.type) return;
      if (opt.cat && t.cat !== opt.cat) return;
      if (opt.account && t.account !== opt.account) return;
      r.count++;
      if (t.type === 'income') r.income = Math.round((r.income + t.amount) * 100) / 100;
      else if (t.type === 'expense') r.expense = Math.round((r.expense + t.amount) * 100) / 100;
    });
    r.net = Math.round((r.income - r.expense) * 100) / 100;
    return r;
  }
  function yearSum(d, year) { return sum(d, { from: year + '-01-01', to: year + '-12-31' }); }
  function monthSum(d, ym) { return sum(d, { from: ym + '-01', to: ym + '-31' }); }

  // 分类排行：{list:[{id,name,amount,pct,color}], total}
  function catRank(d, type, from, to) {
    var map = {}, total = 0;
    d.txns.forEach(function (t) {
      if (t.type !== type || !inRange(t.date, from, to)) return;
      map[t.cat] = (map[t.cat] || 0) + t.amount;
      total += t.amount;
    });
    var list = Object.keys(map).map(function (id) {
      return { id: id, name: catName(d, type, id), amount: Math.round(map[id] * 100) / 100,
        pct: total > 0 ? Math.round(map[id] / total * 1000) / 10 : 0, color: colorOf(d, type, id) };
    });
    list.sort(function (a, b) { return b.amount - a.amount; });
    return { list: list, total: Math.round(total * 100) / 100 };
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

  // 某月每日收支（日历/日内汇总）
  function dailySum(d, ym) {
    var map = {};
    d.txns.forEach(function (t) {
      if (t.date.indexOf(ym) !== 0 || t.type === 'transfer') return;
      var day = t.date.slice(8, 10);
      if (!map[day]) map[day] = { income: 0, expense: 0 };
      map[day][t.type] = Math.round((map[day][t.type] + t.amount) * 100) / 100;
    });
    return map;
  }

  // 预算执行：年度总 / 月度 / 分类
  function budgetProgress(d, year) {
    var from = year + '-01-01', to = year + '-12-31';
    var used = sum(d, { from: from, to: to, type: 'expense' }).expense;
    var annual = num(d.budgets.annual);
    var monthly = num(d.budgets.monthly);
    var now = new Date(), curYm = now.getFullYear() + '-' + pad(now.getMonth() + 1);
    var monthUsed = (curYm.slice(0, 4) === String(year)) ? monthSum(d, curYm).expense : 0;
    var byCat = allCats(d, 'expense').map(function (c) {
      var budget = num(d.budgets.byCat[c.id]);
      var spent = sum(d, { from: from, to: to, type: 'expense', cat: c.id }).expense;
      return { id: c.id, name: c.name, budget: budget, spent: spent,
        pct: budget > 0 ? Math.round(spent / budget * 1000) / 10 : 0, color: colorOf(d, 'expense', c.id) };
    }).filter(function (x) { return x.budget > 0 || x.spent > 0; });
    byCat.sort(function (a, b) { return b.spent - a.spent; });
    return {
      year: year, annual: annual, used: used,
      annualPct: annual > 0 ? Math.round(used / annual * 1000) / 10 : 0,
      remain: Math.round((annual - used) * 100) / 100,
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
      if (t.type === 'income') map[t.account] = Math.round(((map[t.account] || 0) + t.amount) * 100) / 100;
      else if (t.type === 'expense') map[t.account] = Math.round(((map[t.account] || 0) - t.amount) * 100) / 100;
      else if (t.type === 'transfer') {
        map[t.account] = Math.round(((map[t.account] || 0) - t.amount) * 100) / 100;
        if (t.toAccount) map[t.toAccount] = Math.round(((map[t.toAccount] || 0) + t.amount) * 100) / 100;
      }
    });
    var list = d.accounts.map(function (a) {
      return { id: a.id, name: a.name, type: a.type, init: num(a.init), balance: Math.round((map[a.id] || 0) * 100) / 100 };
    });
    var total = list.reduce(function (s, a) { return s + a.balance; }, 0);
    return { list: list, total: Math.round(total * 100) / 100 };
  }

  // 周期记账：展开某年内的虚拟流水（不写回 txns，由调用方决定是否落库）
  function recurringFor(d, year) {
    var out = [];
    d.recurring.forEach(function (r) {
      for (var m = 1; m <= 12; m++) {
        var ym = year + '-' + pad(m);
        var date = ym + '-' + pad(r.day);
        out.push({ id: 'r_' + r.id + '_' + ym, type: r.type, amount: r.amount,
          cat: r.cat, account: r.account, toAccount: '', date: date, note: (r.note || '周期') , recurring: true });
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
    var lines = ['日期,类型,分类,金额,账户,转入账户,备注'];
    var sorted = d.txns.slice().sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
    sorted.forEach(function (t) {
      lines.push([t.date, typeName[t.type] || '支出', t.type === 'transfer' ? '转账' : catName(d, t.type, t.cat),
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
      cAmt = idx(['金额', 'amount']), cAcc = idx(['账户', 'account']), cTo = idx(['转入账户', 'toAccount']), cNote = idx(['备注', 'note']);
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
    var added = 0;
    rows.slice(1).forEach(function (r) {
      var amount = num(r[cAmt]);
      if (!amount) return;
      var tRaw = cType >= 0 ? String(r[cType] || '').trim() : '支出';
      var type = typeMap[tRaw] || 'expense';
      var acc = cAcc >= 0 ? findAccount(r[cAcc]) : d.accounts[0].id;
      var catRaw = cCat >= 0 ? String(r[cCat] || '').trim() : '';
      var catId = catMap[catRaw] || (type === 'income' ? 'other_i' : 'other_e');
      addTxn(d, { type: type, amount: amount, cat: catId, account: acc,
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
    KEY: KEY, CATEGORIES: CATEGORIES, ACCOUNT_TYPES: ACCOUNT_TYPES, CAT_COLOR: CAT_COLOR,
    blank: blank, norm: norm, num: num, uid: uid, today: today, pad: pad, normalizeDate: normalizeDate,
    allCats: allCats, catName: catName, colorOf: colorOf, accountName: accountName,
    addTxn: addTxn, updateTxn: updateTxn, delTxn: delTxn,
    addAccount: addAccount, delAccount: delAccount, addCustomCat: addCustomCat, delCustomCat: delCustomCat,
    sum: sum, yearSum: yearSum, monthSum: monthSum, catRank: catRank, monthlyTrend: monthlyTrend,
    dailySum: dailySum, budgetProgress: budgetProgress, accountBalances: accountBalances,
    recurringFor: recurringFor, materializeRecurring: materializeRecurring,
    csvExport: csvExport, csvImport: csvImport, parseCsv: parseCsv, fmt: fmt
  };
});
