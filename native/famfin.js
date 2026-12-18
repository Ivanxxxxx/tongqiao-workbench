/* 统侨科工作台 · 家庭账本 UI v52
 * 家庭年度预算 + 日常记账二合一。5 个视图：总览 / 明细 / 预算 / 报表 / 设置。
 * 支出红、收入绿（符合国内记账习惯）；全令牌化适配 10 套主题；SVG 图表无外部依赖。
 */
(function () {
  'use strict';
  var C = window.TQFamFinCore;
  var root = null, toast = function () {}, d = null;
  var view = 'dash', editingId = null;
  var filter = { type: '', cat: '', ym: '', q: '' };
  var reportYear = new Date().getFullYear();

  function $(s) { return root.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(root.querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return '¥' + C.fmt(n); }
  function signMoney(n, type) { return (type === 'income' ? '+' : type === 'expense' ? '-' : '') + money(Math.abs(n)); }

  // 分类颜色走主题令牌，切主题时图表跟着变（铁律：禁写死颜色）
  var CAT_VARS = {
    food: 'var(--pink)', transport: 'var(--blue)', shopping: 'var(--purple)', housing: 'var(--amber)',
    daily: 'var(--mint)', fun: 'var(--brand)', medical: 'var(--err)', edu: 'var(--blue)',
    gift: 'var(--pink)', travel: 'var(--mint)', telecom: 'var(--purple)', clothes: 'var(--brand)',
    pet: 'var(--amber)', sport: 'var(--mint)', other_e: 'var(--muted)',
    salary: 'var(--ok)', bonus: 'var(--mint)', parttime: 'var(--blue)', invest: 'var(--purple)',
    reimburse: 'var(--blue)', redpacket: 'var(--pink)', other_i: 'var(--muted)'
  };
  var PALETTE = ['var(--pink)', 'var(--blue)', 'var(--amber)', 'var(--mint)', 'var(--purple)', 'var(--brand)', 'var(--ok)', 'var(--muted)'];
  function catVar(type, id, i) { return CAT_VARS[id] || PALETTE[(i || 0) % PALETTE.length]; }

  // ---------- 持久化 ----------
  function load() { try { return C.norm(JSON.parse(localStorage.getItem(C.KEY) || 'null')); } catch (e) { return C.blank(); } }
  function save() {
    try {
      localStorage.setItem(C.KEY, JSON.stringify(d));
      if (typeof window.__TQ_FAMFIN_CHANGED__ === 'function') window.__TQ_FAMFIN_CHANGED__();
      return true;
    } catch (e) { toast('保存失败：' + e.message); return false; }
  }

  function render(host, ctx) {
    root = host; toast = (ctx && ctx.toast) || function () {};
    if (!C) { host.innerHTML = '<div class="ff-empty">核心模块未加载，请刷新页面</div>'; return; }
    d = load();
    root.innerHTML =
      '<div class="ff-app">' +
        '<div class="cv-hero"><div><div class="ot-kicker">家庭财务</div><h2>家庭账本 · 年度预算</h2>' +
        '<p>年度预算、日常记账、分类报表一体。支出红、收入绿，钱花在哪一目了然。</p></div>' +
        '<button class="ot-btn primary ff-add" id="ffAdd">＋ 记一笔</button></div>' +

        '<nav class="ff-tabs" id="ffTabs">' +
          [['dash', '总览'], ['list', '明细'], ['budget', '预算'], ['report', '报表'], ['setting', '设置']]
            .map(function (t) { return '<button class="ff-tab' + (t[0] === view ? ' on' : '') + '" data-ffview="' + t[0] + '">' + t[1] + '</button>'; }).join('') +
        '</nav>' +

        '<div class="ff-view" id="ffView"></div>' +
      '</div>' +
      '<div class="ff-mask" id="ffMask" hidden></div>';

    bindGlobal();
    showView(view);
  }

  function bindGlobal() {
    $('#ffAdd').onclick = function () { openAdd(); };
    $('#ffTabs').addEventListener('click', function (e) {
      var b = e.target.closest('[data-ffview]');
      if (b) showView(b.getAttribute('data-ffview'));
    });
    $('#ffMask').addEventListener('click', function (e) {
      var cat = e.target.closest('[data-cat]');
      if (cat) { $$('#ffCatWrap .ff-cat').forEach(function (x) { x.classList.toggle('on', x === cat); }); return; }
      if (e.target === $('#ffMask')) closeModal();
    });
  }

  function showView(v) {
    view = v;
    $$('.ff-tab').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-ffview') === v); });
    var host = $('#ffView');
    if (v === 'dash') renderDash(host);
    else if (v === 'list') renderList(host);
    else if (v === 'budget') renderBudget(host);
    else if (v === 'report') renderReport(host);
    else renderSetting(host);
  }

  // ================= 总览（Bento 仪表盘） =================
  function renderDash(host) {
    var y = d.budgets.year || new Date().getFullYear();
    var ys = C.yearSum(d, y);
    var bp = C.budgetProgress(d, y);
    var hasData = d.txns.length > 0;
    host.innerHTML =
      '<div class="ff-bento">' +
        '<div class="ff-kpi ff-kpi-in"><span>本年收入</span><b class="ff-up">' + money(ys.income) + '</b><i>' + y + ' 年累计</i></div>' +
        '<div class="ff-kpi ff-kpi-out"><span>本年支出</span><b class="ff-down">' + money(ys.expense) + '</b><i>' + y + ' 年累计</i></div>' +
        '<div class="ff-kpi"><span>本年结余</span><b>' + money(ys.net) + '</b><i>' + (ys.income > 0 ? '结余率 ' + Math.round(ys.net / ys.income * 100) + '%' : '—') + '</i></div>' +
        '<div class="ff-kpi"><span>净资产</span><b>' + money(C.accountBalances(d).total) + '</b><i>' + d.accounts.length + ' 个账户</i></div>' +

        '<section class="ff-card ff-span2" id="ffBudgetCard">' +
          '<div class="ff-card-h"><h3>年度预算执行</h3><span class="ff-mini">' + y + ' 年</span></div>' +
          budgetBar('年度总预算', bp.used, bp.annual, bp.annualPct) +
          budgetBar('本月预算 · ' + bp.curYm.slice(5) + ' 月', bp.monthUsed, bp.monthly, bp.monthPct) +
          (bp.annual > 0 ? '<div class="ff-budget-foot">' + (bp.remain >= 0 ? '本年度还可支出 <b class="ff-up">' + money(bp.remain) + '</b>' : '已超预算 <b class="ff-down">' + money(-bp.remain) + '</b>') + '</div>' : '<div class="ff-budget-foot ff-hint">还没设预算？到「预算」页设置年度目标。</div>') +
        '</section>' +

        '<section class="ff-card" id="ffRingCard">' +
          '<div class="ff-card-h"><h3>支出构成</h3><span class="ff-mini">' + y + ' 年</span></div>' +
          ringBlock(C.catRank(d, 'expense', y + '-01-01', y + '-12-31')) +
        '</section>' +

        '<section class="ff-card ff-span2" id="ffRecentCard">' +
          '<div class="ff-card-h"><h3>最近流水</h3><button class="ff-link" id="ffMore">查看全部 →</button></div>' +
          recentBlock() +
        '</section>' +
      '</div>';
    $('#ffMore').onclick = function () { showView('list'); };
  }

  function budgetBar(label, used, total, pct) {
    var over = total > 0 && used > total;
    var w = total > 0 ? Math.min(100, pct) : 0;
    return '<div class="ff-bar-row"><div class="ff-bar-top"><span>' + esc(label) + '</span>' +
      '<span>' + money(used) + (total > 0 ? ' / ' + money(total) : ' / 未设置') + '</span></div>' +
      '<div class="ff-bar-track"><i class="' + (over ? 'over' : '') + '" style="width:' + w + '%"></i></div>' +
      (total > 0 ? '<div class="ff-bar-pct' + (over ? ' ff-down' : '') + '">已用 ' + pct + '%' + (over ? ' · 超支' : '') + '</div>' : '') + '</div>';
  }

  function ringBlock(rank) {
    if (!rank.list.length) return '<div class="ff-empty ff-empty-s">暂无支出数据</div>';
    var R = 52, CIRC = 2 * Math.PI * R, off = 0;
    var top = rank.list.slice(0, 8);
    var segs = top.map(function (x, i) {
      var len = rank.total > 0 ? CIRC * x.amount / rank.total : 0;
      var s = '<circle cx="66" cy="66" r="' + R + '" fill="none" stroke="' + catVar('expense', x.id, i) + '" stroke-width="17" ' +
        'stroke-dasharray="' + len.toFixed(2) + ' ' + (CIRC - len).toFixed(2) + '" stroke-dashoffset="' + (-off).toFixed(2) + '" transform="rotate(-90 66 66)"></circle>';
      off += len; return s;
    }).join('');
    var legend = top.slice(0, 6).map(function (x, i) {
      return '<div class="ff-leg"><i style="background:' + catVar('expense', x.id, i) + '"></i><span>' + esc(x.name) + '</span><b>' + x.pct + '%</b></div>';
    }).join('');
    return '<div class="ff-ring-wrap"><svg viewBox="0 0 132 132" class="ff-ring">' + segs +
      '<text x="66" y="62" text-anchor="middle" class="ff-ring-t">支出</text>' +
      '<text x="66" y="80" text-anchor="middle" class="ff-ring-v">' + money(rank.total) + '</text></svg>' +
      '<div class="ff-legend">' + legend + '</div></div>';
  }

  function recentBlock() {
    var list = d.txns.slice().sort(function (a, b) { return a.date < b.date ? 1 : (a.date > b.date ? -1 : 0); }).slice(0, 6);
    if (!list.length) return '<div class="ff-empty">还没有记录，点右上角「＋ 记一笔」开始记账。</div>';
    return '<div class="ff-txlist">' + list.map(function (t) { return txRow(t, false); }).join('') + '</div>';
  }

  function txRow(t, withActions) {
    var isInc = t.type === 'income', isTr = t.type === 'transfer';
    var name = isTr ? ('转至 ' + C.accountName(d, t.toAccount)) : C.catName(d, t.type, t.cat);
    var dot = isTr ? 'var(--muted)' : catVar(t.type, t.cat);
    return '<div class="ff-tx">' +
      '<span class="ff-tx-dot" style="background:' + dot + '">' + (isTr ? '⇄' : esc(name.slice(0, 1))) + '</span>' +
      '<span class="ff-tx-main"><b>' + esc(name) + '</b><i>' + (t.note ? esc(t.note) + ' · ' : '') + esc(t.date) + '</i></span>' +
      '<span class="ff-tx-amt ' + (isInc ? 'ff-up' : isTr ? '' : 'ff-down') + '">' + signMoney(t.amount, t.type) + '</span>' +
      (withActions ? '<span class="ff-tx-act"><button data-edit="' + t.id + '" title="编辑">改</button><button data-del="' + t.id + '" title="删除">删</button></span>' : '') +
      '</div>';
  }

  // ================= 明细 =================
  function renderList(host) {
    var years = {};
    d.txns.forEach(function (t) { years[t.date.slice(0, 7)] = 1; });
    var yms = Object.keys(years).sort().reverse();
    if (filter.ym && yms.indexOf(filter.ym) < 0) yms.unshift(filter.ym);
    host.innerHTML =
      '<section class="ff-card">' +
        '<div class="ff-card-h"><h3>收支明细</h3><span class="ff-mini" id="ffListCount"></span></div>' +
        '<div class="ff-filters">' +
          '<input id="ffSearch" class="ff-input" placeholder="搜索备注 / 分类" value="' + esc(filter.q) + '" />' +
          '<select id="ffFType" class="ff-input"><option value="">全部类型</option><option value="expense"' + (filter.type === 'expense' ? ' selected' : '') + '>支出</option><option value="income"' + (filter.type === 'income' ? ' selected' : '') + '>收入</option><option value="transfer"' + (filter.type === 'transfer' ? ' selected' : '') + '>转账</option></select>' +
          '<select id="ffFym" class="ff-input"><option value="">全部月份</option>' + yms.map(function (m) { return '<option value="' + m + '"' + (filter.ym === m ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select>' +
          '<select id="ffFCat" class="ff-input"><option value="">全部分类</option>' + C.allCats(d, 'expense').concat(C.allCats(d, 'income')).map(function (c) { return '<option value="' + c.id + '"' + (filter.cat === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select>' +
          '<button class="ot-btn ghost" id="ffClearFilter">重置</button>' +
        '</div>' +
        '<div id="ffList" class="ff-list"></div>' +
      '</section>';
    $('#ffSearch').oninput = function () { filter.q = this.value; renderListBody(); };
    $('#ffFType').onchange = function () { filter.type = this.value; renderListBody(); };
    $('#ffFym').onchange = function () { filter.ym = this.value; renderListBody(); };
    $('#ffFCat').onchange = function () { filter.cat = this.value; renderListBody(); };
    $('#ffClearFilter').onclick = function () { filter = { type: '', cat: '', ym: '', q: '' }; renderList(host); };
    renderListBody();
  }
  function filtered() {
    return d.txns.filter(function (t) {
      if (filter.type && t.type !== filter.type) return false;
      if (filter.ym && t.date.slice(0, 7) !== filter.ym) return false;
      if (filter.cat && t.cat !== filter.cat) return false;
      if (filter.q) {
        var q = filter.q.toLowerCase();
        if ((t.note || '').toLowerCase().indexOf(q) < 0 && C.catName(d, t.type, t.cat).toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    }).sort(function (a, b) { return a.date < b.date ? 1 : (a.date > b.date ? -1 : 0); });
  }
  function renderListBody() {
    var list = filtered(), host = $('#ffList');
    var s = C.sum({ txns: list });
    $('#ffListCount').textContent = list.length + ' 笔 · 收 ' + money(s.income) + ' · 支 ' + money(s.expense);
    if (!list.length) { host.innerHTML = '<div class="ff-empty">没有符合条件的记录。</div>'; return; }
    var groups = [], cur = '';
    list.forEach(function (t) { if (t.date !== cur) { cur = t.date; groups.push({ date: cur, items: [] }); } groups[groups.length - 1].items.push(t); });
    host.innerHTML = groups.map(function (g) {
      var dayIn = 0, dayOut = 0;
      g.items.forEach(function (t) { if (t.type === 'income') dayIn += t.amount; if (t.type === 'expense') dayOut += t.amount; });
      return '<div class="ff-day"><div class="ff-day-h"><b>' + esc(g.date) + '</b><span>' +
        (dayIn ? '<i class="ff-up">收 ' + money(dayIn) + '</i>' : '') + (dayOut ? '<i class="ff-down">支 ' + money(dayOut) + '</i>' : '') + '</span></div>' +
        g.items.map(function (t) { return txRow(t, true); }).join('') + '</div>';
    }).join('');
    host.onclick = function (e) {
      var del = e.target.closest('[data-del]'), ed = e.target.closest('[data-edit]');
      if (del) {
        var id = del.getAttribute('data-del');
        if (confirm('删除这笔记录？')) { C.delTxn(d, id); save(); renderListBody(); toast('已删除'); }
      } else if (ed) { openAdd(d.txns.filter(function (t) { return t.id === ed.getAttribute('data-edit'); })[0]); }
    };
  }

  // ================= 预算 =================
  function renderBudget(host) {
    var y = d.budgets.year || new Date().getFullYear(), bp = C.budgetProgress(d, y);
    var years = [];
    var cur = new Date().getFullYear();
    for (var i = cur - 1; i <= cur + 2; i++) years.push(i);
    if (years.indexOf(y) < 0) years.push(y);
    host.innerHTML =
      '<section class="ff-card">' +
        '<div class="ff-card-h"><h3>预算目标</h3><select id="ffBudgetYear" class="ff-mini ff-sel">' + years.map(function (yr) { return '<option value="' + yr + '"' + (yr === y ? ' selected' : '') + '>' + yr + ' 年</option>'; }).join('') + '</select></div>' +
        '<div class="ff-budget-form">' +
          '<label class="ff-field"><span>年度总预算</span><input id="ffAnnual" type="number" min="0" step="0.01" value="' + (d.budgets.annual || '') + '" placeholder="如 120000" /></label>' +
          '<label class="ff-field"><span>月度预算</span><input id="ffMonthly" type="number" min="0" step="0.01" value="' + (d.budgets.monthly || '') + '" placeholder="如 10000" /></label>' +
          '<button class="ot-btn primary" id="ffSaveBudget">保存预算</button>' +
        '</div>' +
        '<div class="ff-budget-progress" id="ffBudgetProg">' + budgetBar('年度总预算', bp.used, bp.annual, bp.annualPct) + budgetBar('本月预算', bp.monthUsed, bp.monthly, bp.monthPct) + '</div>' +
      '</section>' +
      '<section class="ff-card">' +
        '<div class="ff-card-h"><h3>分类预算</h3><span class="ff-mini">按年 · 留空即不限制</span></div>' +
        '<div class="ff-catbudget" id="ffCatBudget">' + C.allCats(d, 'expense').map(function (c) {
          var b = num0(d.budgets.byCat[c.id]);
          return '<label class="ff-cb"><i style="background:' + catVar('expense', c.id) + '"></i><span>' + esc(c.name) + '</span><input type="number" min="0" step="0.01" data-bcat="' + c.id + '" value="' + (b || '') + '" placeholder="—" /></label>';
        }).join('') + '</div>' +
        '<button class="ot-btn ghost" id="ffSaveCatBudget">保存分类预算</button>' +
        '<div class="ff-catprog" id="ffCatProg"></div>' +
      '</section>' +
      '<section class="ff-card" id="ffBudgetTable">' + budgetTable(bp) + '</section>';
    $('#ffBudgetYear').onchange = function () { d.budgets.year = +this.value; save(); renderBudget(host); };
    $('#ffSaveBudget').onclick = function () {
      d.budgets.annual = C.num($('#ffAnnual').value); d.budgets.monthly = C.num($('#ffMonthly').value);
      save(); toast('预算已保存'); renderBudget(host);
    };
    $('#ffSaveCatBudget').onclick = function () {
      $$('[data-bcat]').forEach(function (inp) { d.budgets.byCat[inp.getAttribute('data-bcat')] = C.num(inp.value); });
      save(); toast('分类预算已保存'); renderBudget(host);
    };
  }
  function num0(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
  function budgetTable(bp) {
    if (!bp.byCat.length) return '<div class="ff-card-h"><h3>分类执行</h3></div><div class="ff-empty">设置分类预算后，这里会显示各科目的使用情况。</div>';
    return '<div class="ff-card-h"><h3>分类执行</h3><span class="ff-mini">' + bp.year + ' 年</span></div>' +
      '<div class="ff-btable">' + bp.byCat.map(function (x) {
        var over = x.budget > 0 && x.spent > x.budget;
        return '<div class="ff-bt-row"><span class="ff-bt-name">' + esc(x.name) + '</span>' +
          '<div class="ff-bar-track"><i class="' + (over ? 'over' : '') + '" style="width:' + (x.budget > 0 ? Math.min(100, x.pct) : 100) + '%"></i></div>' +
          '<span class="ff-bt-num">' + money(x.spent) + ' / ' + (x.budget > 0 ? money(x.budget) : '不限') + '</span>' +
          '<span class="ff-bt-pct ' + (over ? 'ff-down' : '') + '">' + (x.budget > 0 ? x.pct + '%' : '—') + '</span></div>';
      }).join('') + '</div>';
  }

  // ================= 报表 =================
  function renderReport(host) {
    var years = {}, cur = new Date().getFullYear();
    d.txns.forEach(function (t) { years[t.date.slice(0, 4)] = 1; });
    years[cur] = 1; years[reportYear] = 1;
    var yrs = Object.keys(years).sort().reverse();
    var trend = C.monthlyTrend(d, reportYear);
    var rankE = C.catRank(d, 'expense', reportYear + '-01-01', reportYear + '-12-31');
    var rankI = C.catRank(d, 'income', reportYear + '-01-01', reportYear + '-12-31');
    var bal = C.accountBalances(d);
    host.innerHTML =
      '<section class="ff-card">' +
        '<div class="ff-card-h"><h3>收支趋势</h3><select id="ffRepYear" class="ff-mini ff-sel">' + yrs.map(function (yr) { return '<option value="' + yr + '"' + (yr === reportYear ? ' selected' : '') + '>' + yr + ' 年</option>'; }).join('') + '</select></div>' +
        lineChart(trend) +
        '<div class="ff-chart-legend"><span><i class="ff-up-dot"></i>收入</span><span><i class="ff-down-dot"></i>支出</span></div>' +
      '</section>' +
      '<div class="ff-report-grid">' +
        '<section class="ff-card"><div class="ff-card-h"><h3>支出构成</h3></div>' + barsBlock(rankE, 'expense') + '</section>' +
        '<section class="ff-card"><div class="ff-card-h"><h3>收入构成</h3></div>' + barsBlock(rankI, 'income') + '</section>' +
      '</div>' +
      '<section class="ff-card"><div class="ff-card-h"><h3>账户余额</h3><span class="ff-mini">合计 ' + money(bal.total) + '</span></div>' +
        (bal.list.length ? '<div class="ff-bal-grid">' + bal.list.map(function (a) { return '<div class="ff-bal"><i>' + esc(a.type.slice(0, 1)) + '</i><span>' + esc(a.name) + '</span><b class="' + (a.balance < 0 ? 'ff-down' : '') + '">' + money(a.balance) + '</b></div>'; }).join('') + '</div>' : '<div class="ff-empty">暂无账户</div>') +
      '</section>';
    $('#ffRepYear').onchange = function () { reportYear = +this.value; renderReport(host); };
  }
  function lineChart(trend) {
    var max = 1;
    trend.forEach(function (t) { max = Math.max(max, t.income, t.expense); });
    var W = 620, H = 200, pl = 10, pr = 10, pt = 12, pb = 26;
    var iw = W - pl - pr, ih = H - pt - pb;
    function px(i) { return pl + i * iw / 11; }
    function py(v) { return pt + ih - (v / max) * ih; }
    function pts(key) { return trend.map(function (t, i) { return px(i).toFixed(1) + ',' + py(t[key]).toFixed(1); }).join(' '); }
    var area = 'M ' + px(0).toFixed(1) + ',' + (pt + ih) + ' L ' + trend.map(function (t, i) { return px(i).toFixed(1) + ',' + py(t.expense).toFixed(1); }).join(' L ') + ' L ' + px(11).toFixed(1) + ',' + (pt + ih) + ' Z';
    var months = trend.map(function (t, i) { return '<text x="' + px(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle" class="ff-axis">' + (i + 1) + '</text>'; }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="ff-line" preserveAspectRatio="none">' +
      '<path d="' + area + '" fill="var(--brand)" opacity="0.08"></path>' +
      '<polyline points="' + pts('income') + '" fill="none" stroke="var(--ok)" stroke-width="2.5" stroke-linejoin="round"></polyline>' +
      '<polyline points="' + pts('expense') + '" fill="none" stroke="var(--err)" stroke-width="2.5" stroke-linejoin="round"></polyline>' +
      trend.map(function (t, i) { return '<circle cx="' + px(i).toFixed(1) + '" cy="' + py(t.expense).toFixed(1) + '" r="2.5" fill="var(--err)"></circle>'; }).join('') +
      months + '</svg>';
  }
  function barsBlock(rank, type) {
    if (!rank.list.length) return '<div class="ff-empty ff-empty-s">暂无数据</div>';
    var max = rank.list[0].amount || 1;
    return '<div class="ff-bars">' + rank.list.slice(0, 10).map(function (x, i) {
      return '<div class="ff-bar-item"><span class="ff-bar-name">' + esc(x.name) + '</span>' +
        '<div class="ff-bar-track"><i style="width:' + Math.round(x.amount / max * 100) + '%;background:' + catVar(type, x.id, i) + '"></i></div>' +
        '<span class="ff-bar-val">' + money(x.amount) + '</span></div>';
    }).join('') + '</div>';
  }

  // ================= 设置 =================
  function renderSetting(host) {
    host.innerHTML =
      '<section class="ff-card"><div class="ff-card-h"><h3>账户管理</h3><span class="ff-mini">期初余额 + 收支自动累计</span></div>' +
        '<div class="ff-acc-list" id="ffAccList">' + d.accounts.map(function (a) {
          return '<div class="ff-acc"><i>' + esc(a.type.slice(0, 1)) + '</i><span><b>' + esc(a.name) + '</b><small>' + esc(a.type) + '</small></span>' +
            '<label class="ff-acc-init">期初 <input type="number" step="0.01" data-init="' + a.id + '" value="' + a.init + '" /></label>' +
            '<button data-delacc="' + a.id + '">删除</button></div>';
        }).join('') + '</div>' +
        '<div class="ff-add-acc"><input id="ffNewAccName" class="ff-input" placeholder="新账户名称" />' +
          '<select id="ffNewAccType" class="ff-input">' + C.ACCOUNT_TYPES.map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select>' +
          '<input id="ffNewAccInit" class="ff-input" type="number" step="0.01" placeholder="期初余额" />' +
          '<button class="ot-btn primary" id="ffAddAcc">添加账户</button></div>' +
      '</section>' +
      '<section class="ff-card"><div class="ff-card-h"><h3>自定义分类</h3><span class="ff-mini">内置分类外的补充</span></div>' +
        '<div class="ff-cat-manage">' + ['expense', 'income'].map(function (tp) {
          return '<div class="ff-cm-col"><b>' + (tp === 'expense' ? '支出分类' : '收入分类') + '</b>' +
            '<div class="ff-cm-tags">' + (d.customCats[tp].length ? d.customCats[tp].map(function (c) { return '<span>' + esc(c.name) + '<button data-delcat="' + tp + ':' + c.id + '">×</button></span>'; }).join('') : '<i class="ff-hint">暂无自定义分类</i>') + '</div>' +
            '<div class="ff-cm-add"><input class="ff-input" data-newcat="' + tp + '" placeholder="分类名" /><button class="ot-btn ghost" data-addcat="' + tp + '">添加</button></div></div>';
        }).join('') + '</div>' +
      '</section>' +
      '<section class="ff-card"><div class="ff-card-h"><h3>周期记账</h3><span class="ff-mini">房租 / 订阅 / 固定工资，自动记账</span></div>' +
        '<div class="ff-rec-list" id="ffRecList">' + (d.recurring.length ? d.recurring.map(function (r) {
          return '<div class="ff-rec"><span>' + (r.type === 'income' ? '收' : '支') + ' · ' + esc(C.catName(d, r.type, r.cat)) + ' · ' + esc(C.accountName(d, r.account)) + '</span>' +
            '<b>' + money(r.amount) + ' / 每月 ' + r.day + ' 日</b><button data-delrec="' + r.id + '">删除</button></div>';
        }).join('') : '<div class="ff-empty ff-empty-s">暂无周期记账</div>') + '</div>' +
        '<div class="ff-rec-add">' +
          '<select id="ffRecType" class="ff-input"><option value="expense">支出</option><option value="income">收入</option></select>' +
          '<select id="ffRecCat" class="ff-input">' + C.allCats(d, 'expense').map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '</option>'; }).join('') + '</select>' +
          '<input id="ffRecAmt" class="ff-input" type="number" step="0.01" placeholder="金额" />' +
          '<select id="ffRecAcc" class="ff-input">' + d.accounts.map(function (a) { return '<option value="' + a.id + '">' + esc(a.name) + '</option>'; }).join('') + '</select>' +
          '<input id="ffRecDay" class="ff-input" type="number" min="1" max="28" value="1" placeholder="日" />' +
          '<button class="ot-btn primary" id="ffAddRec">添加</button>' +
        '</div>' +
        '<div class="ff-rec-foot"><button class="ot-btn ghost" id="ffMatRec">把本年周期账生成到明细</button></div>' +
      '</section>' +
      '<section class="ff-card"><div class="ff-card-h"><h3>数据管理</h3></div>' +
        '<div class="ff-data-actions"><button class="ot-btn ghost" id="ffExport">导出 CSV</button>' +
          '<label class="ot-btn ghost ff-import-label">导入 CSV<input type="file" id="ffImport" accept=".csv,text/csv" hidden /></label>' +
          '<button class="ot-btn danger" id="ffClearData">清空全部数据</button></div>' +
        '<div class="ff-hint ff-data-note">数据只存在本机浏览器，随「网站备份」一起打包。导出的 CSV 可用 Excel 打开。</div>' +
      '</section>';
    bindSetting(host);
  }
  function bindSetting(host) {
    $('#ffAccList').onclick = function (e) {
      var b = e.target.closest('[data-delacc]');
      if (b) { if (C.delAccount(d, b.getAttribute('data-delacc'))) { save(); renderSetting(host); toast('账户已删除'); } else toast('该账户已有流水或为最后一个账户，不能删除'); }
    };
    $('#ffAccList').onchange = function (e) {
      var inp = e.target.closest('[data-init]');
      if (inp) { d.accounts.forEach(function (a) { if (a.id === inp.getAttribute('data-init')) a.init = C.num(inp.value); }); save(); }
    };
    $('#ffAddAcc').onclick = function () {
      var n = $('#ffNewAccName').value.trim();
      if (!n) { toast('请填写账户名称'); return; }
      C.addAccount(d, { name: n, type: $('#ffNewAccType').value, init: $('#ffNewAccInit').value });
      save(); renderSetting(host); toast('账户已添加');
    };
    $('.ff-cat-manage').onclick = function (e) {
      var add = e.target.closest('[data-addcat]'), del = e.target.closest('[data-delcat]');
      if (add) {
        var tp = add.getAttribute('data-addcat'), inp = root.querySelector('[data-newcat="' + tp + '"]');
        if (C.addCustomCat(d, tp, inp.value)) { save(); renderSetting(host); toast('分类已添加'); }
      } else if (del) {
        var parts = del.getAttribute('data-delcat').split(':');
        if (C.delCustomCat(d, parts[0], parts[1])) { save(); renderSetting(host); toast('分类已删除'); }
        else toast('该分类已有流水，不能删除');
      }
    };
    $('#ffRecType').onchange = syncRecCats;
    $('#ffAddRec').onclick = function () {
      d.recurring.push({ id: C.uid(), type: $('#ffRecType').value, cat: $('#ffRecCat').value,
        amount: C.num($('#ffRecAmt').value), account: $('#ffRecAcc').value, day: Math.max(1, Math.min(28, +$('#ffRecDay').value || 1)), note: '周期' });
      save(); renderSetting(host); toast('周期记账已添加');
    };
    $('#ffRecList').onclick = function (e) {
      var b = e.target.closest('[data-delrec]');
      if (b) { d.recurring = d.recurring.filter(function (r) { return r.id !== b.getAttribute('data-delrec'); }); save(); renderSetting(host); toast('已删除'); }
    };
    $('#ffMatRec').onclick = function () {
      var y = d.budgets.year || new Date().getFullYear();
      var n = C.materializeRecurring(d, y, y + '-01-01', y + '-12-31');
      save(); toast(n ? ('已生成 ' + n + ' 笔') : '本年周期账已全部生成过');
    };
    $('#ffExport').onclick = exportCsv;
    $('#ffImport').onchange = importCsv;
    $('#ffClearData').onclick = function () {
      if (confirm('确定清空全部账本数据？此操作不可撤销，建议先做网站备份。')) {
        d = C.blank(); save(); renderSetting(host); toast('数据已清空');
      }
    };
    function syncRecCats() {
      var tp = $('#ffRecType').value;
      $('#ffRecCat').innerHTML = C.allCats(d, tp).map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '</option>'; }).join('');
    }
  }

  function exportCsv() {
    var csv = C.csvExport(d);
    var blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '家庭账本_' + (d.budgets.year || new Date().getFullYear()) + '_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(a.href); }, 1500);
    toast('CSV 已导出');
  }
  function importCsv(e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      var r = C.csvImport(d, reader.result);
      if (r.error) { toast('导入失败：' + r.error); return; }
      save(); showView(view); toast('成功导入 ' + r.added + ' 笔');
    };
    reader.readAsText(f, 'utf-8');
    e.target.value = '';
  }

  // ================= 记一笔弹窗 =================
  function openAdd(txn) {
    editingId = txn ? txn.id : null;
    var t = txn || { type: 'expense', amount: '', cat: 'food', account: d.accounts[0].id, toAccount: '', date: C.today(), note: '' };
    var mask = $('#ffMask');
    mask.innerHTML =
      '<div class="ff-modal" id="ffModal">' +
        '<div class="ff-modal-h"><h3>' + (editingId ? '编辑记录' : '记一笔') + '</h3><button id="ffClose">×</button></div>' +
        '<div class="ff-type-switch">' +
          [['expense', '支出'], ['income', '收入'], ['transfer', '转账']].map(function (x) {
            return '<button class="ff-ts' + (t.type === x[0] ? ' on' : '') + '" data-ftype="' + x[0] + '">' + x[1] + '</button>';
          }).join('') + '</div>' +
        '<div class="ff-amount-wrap"><span>¥</span><input id="ffAmount" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="' + (t.amount || '') + '" /></div>' +
        '<div id="ffCatWrap" class="ff-cat-wrap">' + catPicker(t.type, t.cat) + '</div>' +
        '<div id="ffTransferWrap" class="ff-transfer-wrap"' + (t.type === 'transfer' ? '' : ' hidden') + '>' +
          '<label class="ff-field"><span>转入账户</span><select id="ffToAccount" class="ff-input">' + d.accounts.map(function (a) { return '<option value="' + a.id + '"' + (a.id === t.toAccount ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('') + '</select></label>' +
        '</div>' +
        '<div class="ff-form-row">' +
          '<label class="ff-field"><span>账户</span><select id="ffAccount" class="ff-input">' + d.accounts.map(function (a) { return '<option value="' + a.id + '"' + (a.id === t.account ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('') + '</select></label>' +
          '<label class="ff-field"><span>日期</span><input id="ffDate" class="ff-input ff-date" value="' + esc(t.date) + '" placeholder="单击选日期，双击手输" /></label>' +
        '</div>' +
        '<label class="ff-field"><span>备注</span><input id="ffNote" class="ff-input" value="' + esc(t.note) + '" placeholder="选填，如：超市采购" /></label>' +
        '<div class="ff-modal-foot"><button class="ot-btn ghost" id="ffCancel">取消</button><button class="ot-btn primary" id="ffSave">' + (editingId ? '保存修改' : '保存') + '</button></div>' +
      '</div>';
    mask.hidden = false;
    var dateInput = $('#ffDate');
    if (window.TQDatePicker && !window.TQDatePicker.isAttached(dateInput)) window.TQDatePicker.attach(dateInput, { placeholder: '单击选日期，双击手输' });
    $('#ffClose').onclick = closeModal;
    $('#ffCancel').onclick = closeModal;
    $('.ff-type-switch').onclick = function (e) {
      var b = e.target.closest('[data-ftype]');
      if (!b) return;
      $$('.ff-ts').forEach(function (x) { x.classList.toggle('on', x === b); });
      var tp = b.getAttribute('data-ftype');
      $('#ffCatWrap').innerHTML = catPicker(tp, tp === 'income' ? 'salary' : 'food');
      $('#ffCatWrap').hidden = tp === 'transfer';
      $('#ffTransferWrap').hidden = tp !== 'transfer';
    };
    $('#ffCatWrap').hidden = t.type === 'transfer';
    $('#ffSave').onclick = doSave;
    setTimeout(function () { var el = $('#ffAmount'); if (el) el.focus(); }, 50);
  }
  function catPicker(type, current) {
    if (type === 'transfer') return '';
    var list = C.allCats(d, type);
    return '<div class="ff-cat-grid">' + list.map(function (c, i) {
      return '<button class="ff-cat' + (c.id === current ? ' on' : '') + '" data-cat="' + c.id + '"><i style="background:' + catVar(type, c.id, i) + '"></i>' + esc(c.name) + '</button>';
    }).join('') + '</div>';
  }
  function doSave() {
    var type = $('.ff-ts.on').getAttribute('data-ftype');
    var amount = C.num($('#ffAmount').value);
    if (amount <= 0) { toast('请输入金额'); $('#ffAmount').focus(); return; }
    var date = C.normalizeDate($('#ffDate').value) || C.today();
    var catBtn = $('#ffCatWrap').querySelector('.ff-cat.on');
    var payload = {
      type: type, amount: amount,
      cat: type === 'transfer' ? 'transfer' : (catBtn ? catBtn.getAttribute('data-cat') : (type === 'income' ? 'other_i' : 'other_e')),
      account: $('#ffAccount').value, toAccount: type === 'transfer' ? $('#ffToAccount').value : '',
      date: date, note: $('#ffNote').value.trim()
    };
    if (editingId) C.updateTxn(d, editingId, payload);
    else C.addTxn(d, payload);
    save(); closeModal(); showView(view); toast(editingId ? '已保存修改' : '已记账');
  }
  function closeModal() { var m = $('#ffMask'); if (m) { m.hidden = true; m.innerHTML = ''; } }

  window.TQFamFin = {
    render: render,
    _debug: {
      data: function () { return d; },
      setData: function (x) { d = C.norm(x); save(); },
      core: C,
      view: function () { return view; },
      showView: showView,
      openAdd: openAdd,
      filtered: filtered
    }
  };
})();
