/* 统侨科工作台 · 家庭账本 UI v53
 * 家庭年度预算 + 日常记账二合一。5 个视图：总览 / 明细 / 预算 / 报表 / 设置。
 * v53：预算改为「成员 × 月份 × 分类」表格（两人各自一份，可合并看全家年度）；
 *      分类可新增/改名/删除；记账按成员归属；下拉框走全站统一样式。
 * 支出红、收入绿（符合国内记账习惯）；全令牌化适配 10 套主题；SVG 图表无外部依赖。
 */
(function () {
  'use strict';
  var C = window.TQFamFinCore;
  var root = null, toast = function () {}, d = null;
  var view = 'dash', editingId = null;
  var filter = { type: '', cat: '', ym: '', q: '', member: '' };
  var reportYear = new Date().getFullYear();
  var budgetMember = '';           // 当前预算成员 id 或 'all'
  var copyFromMonth = new Date().getMonth() + 1;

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
    if (!budgetMember || (budgetMember !== 'all' && !d.members.some(function (m) { return m.id === budgetMember; }))) budgetMember = d.members[0].id;
    root.innerHTML =
      '<div class="ff-app">' +
        '<div class="cv-hero"><div><div class="ot-kicker">家庭财务</div><h2>家庭账本 · 年度预算</h2>' +
        '<p>两个人各自的每月分类预算，合并看全家一年要花多少；日常记账、报表一体。</p></div>' +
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
    var mg = C.budgetMerge(d, y);
    host.innerHTML =
      '<div class="ff-bento">' +
        '<div class="ff-kpi ff-kpi-in"><span>本年收入</span><b class="ff-up">' + money(ys.income) + '</b><i>' + y + ' 年累计</i></div>' +
        '<div class="ff-kpi ff-kpi-out"><span>本年支出</span><b class="ff-down">' + money(ys.expense) + '</b><i>' + y + ' 年累计</i></div>' +
        '<div class="ff-kpi"><span>本年结余</span><b>' + money(ys.net) + '</b><i>' + (ys.income > 0 ? '结余率 ' + Math.round(ys.net / ys.income * 100) + '%' : '—') + '</i></div>' +
        '<div class="ff-kpi"><span>净资产</span><b>' + money(C.accountBalances(d).total) + '</b><i>' + d.accounts.length + ' 个账户</i></div>' +

        '<section class="ff-card ff-span2" id="ffBudgetCard">' +
          '<div class="ff-card-h"><h3>年度预算执行</h3><span class="ff-mini">' + y + ' 年 · 两人合并</span></div>' +
          budgetBar('年度总预算（两人合并）', bp.used, bp.annual, bp.annualPct) +
          budgetBar('本月预算 · ' + bp.curYm.slice(5) + ' 月', bp.monthUsed, bp.monthly, bp.monthPct) +
          (bp.annual > 0
            ? '<div class="ff-budget-foot">' +
                (bp.remain >= 0 ? '本年度还可支出 <b class="ff-up">' + money(bp.remain) + '</b>' : '已超预算 <b class="ff-down">' + money(-bp.remain) + '</b>') +
                ' · ' + mg.perMember.map(function (p) { return esc(p.name) + ' 全年 ' + money(p.annual); }).join(' / ') +
              '</div>'
            : '<div class="ff-budget-foot ff-hint">还没设预算？到「预算」页，按成员、按月、按分类填一张表，这里会显示执行进度。</div>') +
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
      '<span class="ff-tx-main"><b>' + esc(name) + '</b><i>' + (t.note ? esc(t.note) + ' · ' : '') + esc(t.date) +
        ' · ' + esc(C.memberName(d, t.member)) + '</i></span>' +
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
          '<select id="ffFMember" class="ff-input"><option value="">全部成员</option>' + d.members.map(function (m) { return '<option value="' + esc(m.id) + '"' + (filter.member === m.id ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('') + '</select>' +
          '<select id="ffFym" class="ff-input"><option value="">全部月份</option>' + yms.map(function (m) { return '<option value="' + m + '"' + (filter.ym === m ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select>' +
          '<select id="ffFCat" class="ff-input"><option value="">全部分类</option>' + C.allCats(d, 'expense').concat(C.allCats(d, 'income')).map(function (c) { return '<option value="' + esc(c.id) + '"' + (filter.cat === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select>' +
          '<button class="ot-btn ghost" id="ffClearFilter">重置</button>' +
        '</div>' +
        '<div id="ffList" class="ff-list"></div>' +
      '</section>';
    $('#ffSearch').oninput = function () { filter.q = this.value; renderListBody(); };
    $('#ffFType').onchange = function () { filter.type = this.value; renderListBody(); };
    $('#ffFMember').onchange = function () { filter.member = this.value; renderListBody(); };
    $('#ffFym').onchange = function () { filter.ym = this.value; renderListBody(); };
    $('#ffFCat').onchange = function () { filter.cat = this.value; renderListBody(); };
    $('#ffClearFilter').onclick = function () { filter = { type: '', cat: '', ym: '', q: '', member: '' }; renderList(host); };
    renderListBody();
  }
  function filtered() {
    return d.txns.filter(function (t) {
      if (filter.type && t.type !== filter.type) return false;
      if (filter.member && t.member !== filter.member) return false;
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

  // ================= 预算（成员 × 月份 × 分类） =================
  function budgetYears(y) {
    var years = [], cur = new Date().getFullYear();
    for (var i = cur - 1; i <= cur + 3; i++) years.push(i);
    if (years.indexOf(y) < 0) years.push(y);
    Object.keys(d.budgets.byYear || {}).forEach(function (k) { var n = +k; if (years.indexOf(n) < 0) years.push(n); });
    Object.keys(d.txns || {}).forEach(function (i) { var n = +d.txns[i].date.slice(0, 4); if (n && years.indexOf(n) < 0) years.push(n); });
    years.sort(function (a, b) { return a - b; });
    return years;
  }

  function memberTabsHtml(active) {
    return '<div class="ff-btabs" id="ffMemberTabs">' +
      d.members.map(function (m) {
        return '<span class="ff-btab-wrap">' +
          '<button class="ff-btab' + (active === m.id ? ' on' : '') + '" data-bmember="' + esc(m.id) + '">' + esc(m.name) + ' 的预算</button>' +
          '<button class="ff-btab-edit' + (active === m.id ? ' on' : '') + '" type="button" data-renamem="' + esc(m.id) + '" title="修改「' + esc(m.name) + '」的名称" aria-label="修改成员名称">' +
            '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>' +
          '</button>' +
        '</span>';
      }).join('') +
      '<button class="ff-btab ff-btab-all' + (active === 'all' ? ' on' : '') + '" data-bmember="all">合并汇总</button>' +
      '</div>';
  }

  function renderBudget(host) {
    var y = d.budgets.year || new Date().getFullYear();
    var years = budgetYears(y);
    var mid = budgetMember;
    if (mid !== 'all' && !d.members.some(function (m) { return m.id === mid; })) mid = d.members[0].id;
    var isAll = mid === 'all';
    var grid = isAll ? C.budgetMerge(d, y) : C.budgetGrid(d, y, mid);
    var bp = C.budgetProgress(d, y, isAll ? '' : mid);
    var label = isAll ? '全家合并' : C.memberName(d, mid);

    var yearSel = '<select id="ffBudgetYear" class="ff-sel">' + years.map(function (yr) {
      return '<option value="' + yr + '"' + (yr === y ? ' selected' : '') + '>' + yr + ' 年</option>';
    }).join('') + '</select>';

    var html =
      '<section class="ff-card" id="ffBudgetMainCard">' +
        '<div class="ff-card-h"><h3>预算规划 · ' + esc(label) + '</h3>' + memberTabsHtml(mid) + '</div>' +
        '<div class="ff-budget-tools">' +
          '<span class="ff-tool-lab">年度</span>' + yearSel;
    if (!isAll) {
      html +=
          '<span class="ff-tool-gap"></span>' +
          '<span class="ff-tool-lab">把</span>' +
          '<select id="ffCopyFrom" class="ff-sel">' + Array.apply(null, { length: 12 }).map(function (_, i) {
            var m = i + 1;
            return '<option value="' + m + '"' + (m === copyFromMonth ? ' selected' : '') + '>' + m + ' 月</option>';
          }).join('') + '</select>' +
          '<button class="ot-btn ghost ff-btn-sm" id="ffCopyAll">填到全年</button>' +
          '<button class="ot-btn ghost ff-btn-sm" id="ffCopyPrev">沿用上一年</button>' +
          '<button class="ot-btn ghost ff-btn-sm" id="ffClearMember">清空本年</button>';
    }
    html += '</div>';

    if (isAll) {
      html += mergeCardsHtml(grid) + mergeTableHtml(grid) +
        '<div class="ff-mx-sum" id="ffMxSum">' +
          '全家全年预算合计 <b>' + money(grid.annual) + '</b> · 平均每月 <b>' + money(grid.avgMonth) + '</b>' +
          ' · ' + grid.perMember.map(function (p) { return esc(p.name) + ' <b>' + money(p.annual) + '</b>'; }).join(' + ') +
        '</div>' +
        '<div class="ff-hint ff-data-note">两个人各自的预算相加就是全家一年大概要花的钱；切换上方成员可分别修改。</div>';
    } else {
      html += matrixHtml(grid, mid) +
        '<div class="ff-mx-sum" id="ffMxSum">' + mxSumText(grid) + '</div>' +
        '<div class="ff-hint ff-data-note">每月每类直接填金额（元），改完自动保存；留空为 0。「填到全年」会把所选月份的预算复制到 12 个月。</div>';
    }
    html += '</section>' +
      '<section class="ff-card" id="ffBudgetExec">' + execInner(bp, label) + '</section>';

    host.innerHTML = html;
    bindBudget(host, y, mid, isAll);
  }

  function mxSumText(grid) {
    var n = grid.rows.filter(function (r) { return r.total > 0; }).length;
    return '全年预算合计 <b>' + money(grid.annual) + '</b> · 月均 <b>' + money(grid.avgMonth) + '</b> · 已设 <b>' + n + '</b> 个分类';
  }

  function mergeCardsHtml(mg) {
    var cards = mg.perMember.map(function (p) {
      return '<div class="ff-bm-card"><span>' + esc(p.name) + ' · 全年预算</span><b>' + money(p.annual) + '</b><i>月均 ' + money(C.num(p.annual) / 12) + '</i></div>';
    }).join('');
    return '<div class="ff-bm-cards">' + cards +
      '<div class="ff-bm-card ff-bm-total"><span>全家全年预算合计</span><b>' + money(mg.annual) + '</b><i>' + mg.perMember.map(function (p) { return esc(p.name); }).join(' + ') + '</i></div>' +
      '<div class="ff-bm-card"><span>平均每月</span><b>' + money(mg.avgMonth) + '</b><i>两人合计</i></div>' +
      '</div>';
  }

  function matrixHtml(grid, mid) {
    var head = '<tr><th class="ff-mx-cat">分类</th>' +
      Array.apply(null, { length: 12 }).map(function (_, i) { return '<th>' + (i + 1) + '月</th>'; }).join('') +
      '<th class="ff-mx-tot">全年</th></tr>';
    var body = grid.rows.map(function (r, ri) {
      return '<tr><th class="ff-mx-cat" scope="row"><i class="ff-cat-dot" style="background:' + catVar('expense', r.id, ri) + '"></i>' + esc(r.name) + '</th>' +
        r.cells.map(function (v, ci) {
          return '<td><input class="ff-mx-in" type="number" min="0" step="0.01" inputmode="decimal" placeholder="—" ' +
            'data-bm="' + esc(mid) + ':' + (ci + 1) + ':' + esc(r.id) + '" value="' + (v ? v : '') + '" /></td>';
        }).join('') +
        '<td class="ff-mx-tot" data-rowtotal="' + esc(r.id) + '">' + (r.total ? C.fmt(r.total) : '—') + '</td></tr>';
    }).join('');
    var foot = '<tr><th class="ff-mx-cat">每月合计</th>' +
      grid.monthTotals.map(function (v, ci) { return '<td class="ff-mx-mtot" data-mtotal="' + (ci + 1) + '">' + (v ? C.fmt(v) : '—') + '</td>'; }).join('') +
      '<td class="ff-mx-tot" id="ffMxAnnual">' + (grid.annual ? C.fmt(grid.annual) : '—') + '</td></tr>';
    return '<div class="ff-mx-wrap"><table class="ff-mx"><thead>' + head + '</thead><tbody>' + body + '</tbody><tfoot>' + foot + '</tfoot></table></div>';
  }

  function mergeTableHtml(mg) {
    var ms = d.members;
    var head = '<tr><th class="ff-mx-cat">分类</th>' + ms.map(function (m) { return '<th>' + esc(m.name) + '</th>'; }).join('') +
      '<th class="ff-mx-tot">全家合计</th><th class="ff-mx-tot">月均</th></tr>';
    var body = mg.rows.map(function (r, ri) {
      return '<tr><th class="ff-mx-cat" scope="row"><i class="ff-cat-dot" style="background:' + catVar('expense', r.id, ri) + '"></i>' + esc(r.name) + '</th>' +
        ms.map(function (m) { var v = r.byMember[m.id] || 0; return '<td class="ff-mx-num">' + (v ? C.fmt(v) : '—') + '</td>'; }).join('') +
        '<td class="ff-mx-tot">' + (r.total ? C.fmt(r.total) : '—') + '</td>' +
        '<td class="ff-mx-num">' + (r.total ? C.fmt(C.num(r.total) / 12) : '—') + '</td></tr>';
    }).join('');
    var foot = '<tr><th class="ff-mx-cat">合计</th>' +
      mg.perMember.map(function (p) { return '<td class="ff-mx-num">' + (p.annual ? C.fmt(p.annual) : '—') + '</td>'; }).join('') +
      '<td class="ff-mx-tot" id="ffMxAnnual">' + (mg.annual ? C.fmt(mg.annual) : '—') + '</td>' +
      '<td class="ff-mx-num">' + (mg.avgMonth ? C.fmt(mg.avgMonth) : '—') + '</td></tr>';
    return '<div class="ff-mx-wrap"><table class="ff-mx ff-mx-merge"><thead>' + head + '</thead><tbody>' + body + '</tbody><tfoot>' + foot + '</tfoot></table></div>';
  }

  function execInner(bp, label) {
    return '<div class="ff-card-h"><h3>执行情况 · ' + esc(label) + '</h3><span class="ff-mini">' + bp.year + ' 年 · 已花 ' + money(bp.used) +
      (bp.annual ? ' / 预算 ' + money(bp.annual) + '（' + bp.annualPct + '%）' : '') + '</span></div>' + budgetTable(bp);
  }

  function budgetTable(bp) {
    if (!bp.byCat.length) return '<div id="ffBudgetTable"><div class="ff-empty">还没有预算和支出数据。在上方表格填好后，这里会显示每个分类的执行进度。</div></div>';
    return '<div class="ff-btable" id="ffBudgetTable">' + bp.byCat.map(function (x) {
      var over = x.budget > 0 && x.spent > x.budget;
      return '<div class="ff-bt-row"><span class="ff-bt-name">' + esc(x.name) + '</span>' +
        '<div class="ff-bar-track"><i class="' + (over ? 'over' : '') + '" style="width:' + (x.budget > 0 ? Math.min(100, x.pct) : 100) + '%"></i></div>' +
        '<span class="ff-bt-num">' + money(x.spent) + ' / ' + (x.budget > 0 ? money(x.budget) : '未设预算') + '</span>' +
        '<span class="ff-bt-pct ' + (over ? 'ff-down' : '') + '">' + (x.budget > 0 ? x.pct + '%' : '—') + '</span></div>';
    }).join('') + '</div>';
  }

  // 改完一个格子后原地刷新合计，不重建表格（保持滚动位置）
  function refreshBudgetTotals(y, mid) {
    var g = C.budgetGrid(d, y, mid);
    g.rows.forEach(function (r) {
      var el = root.querySelector('[data-rowtotal="' + r.id + '"]');
      if (el) el.textContent = r.total ? C.fmt(r.total) : '—';
    });
    g.monthTotals.forEach(function (v, i) {
      var el = root.querySelector('[data-mtotal="' + (i + 1) + '"]');
      if (el) el.textContent = v ? C.fmt(v) : '—';
    });
    var an = $('#ffMxAnnual'); if (an) an.textContent = g.annual ? C.fmt(g.annual) : '—';
    var sum = $('#ffMxSum'); if (sum) sum.innerHTML = mxSumText(g);
    var ex = $('#ffBudgetExec');
    if (ex) ex.innerHTML = execInner(C.budgetProgress(d, y, mid), C.memberName(d, mid));
  }

  function bindBudget(host, y, mid, isAll) {
    $('#ffMemberTabs').onclick = function (e) {
      var ed = e.target.closest('[data-renamem]');
      if (ed) { openRenameMember(ed.getAttribute('data-renamem')); return; }
      var b = e.target.closest('[data-bmember]');
      if (!b) return;
      var next = b.getAttribute('data-bmember');
      if (next === budgetMember) return;
      budgetMember = next;
      renderBudget(host);
    };
    $('#ffMemberTabs').ondblclick = function (e) {
      var b = e.target.closest('[data-bmember]');
      if (b && b.getAttribute('data-bmember') !== 'all') openRenameMember(b.getAttribute('data-bmember'));
    };
    $('#ffBudgetYear').onchange = function () {
      d.budgets.year = +this.value; save(); renderBudget(host);
    };
    if (isAll) return;

    var card = $('#ffBudgetMainCard');
    card.addEventListener('change', function (e) {
      var inp = e.target.closest('[data-bm]');
      if (!inp) return;
      var p = inp.getAttribute('data-bm').split(':');
      var v = C.num(inp.value);
      if (v < 0) v = 0;
      C.setBudget(d, y, p[0], +p[1], p[2], v);
      save();
      inp.value = v ? v : '';
      refreshBudgetTotals(y, mid);
    });
    $('#ffCopyFrom').onchange = function () { copyFromMonth = +this.value; };
    $('#ffCopyAll').onclick = function () {
      var m = +$('#ffCopyFrom').value;
      if (!confirm('把 ' + m + ' 月的预算复制到全年 12 个月？' + C.memberName(d, mid) + '今年其它月份的预算会被覆盖。')) return;
      C.copyMonthToYear(d, y, mid, m); save(); renderBudget(host); toast('已把 ' + m + ' 月预算填到全年');
    };
    $('#ffCopyPrev').onclick = function () {
      var prevHas = ((d.budgets.byYear || {})[String(y - 1)] || {})[mid];
      if (!prevHas) { toast((y - 1) + ' 年没有可沿用的预算'); return; }
      if (!confirm('把 ' + (y - 1) + ' 年的预算复制到 ' + y + ' 年？会覆盖当前年的设置。')) return;
      var n = C.copyPrevYear(d, y - 1, y, mid); save(); renderBudget(host); toast(n ? '已沿用 ' + (y - 1) + ' 年预算' : '上一年没有可沿用的预算');
    };
    $('#ffClearMember').onclick = function () {
      if (!confirm('清空 ' + C.memberName(d, mid) + ' ' + y + ' 年的全部预算？')) return;
      C.clearMemberYear(d, y, mid); save(); renderBudget(host); toast('已清空该成员本年预算');
    };
  }

  // 预算页直接改成员名称（也可双击页签）
  function openRenameMember(id) {
    var cur = d.members.filter(function (m) { return m.id === id; })[0];
    if (!cur) return;
    var mask = $('#ffMask');
    mask.innerHTML =
      '<div class="ff-modal ff-rename-modal" id="ffRenameModal" role="dialog" aria-modal="true" aria-label="修改成员名称">' +
        '<div class="ff-modal-h"><h3>修改成员名称</h3><button id="ffRenameClose" aria-label="关闭">×</button></div>' +
        '<label class="ff-field"><span>成员名称</span><input id="ffRenameInput" class="ff-input" maxlength="10" value="' + esc(cur.name) + '" placeholder="如：老公 / 老婆 / 爸爸" autocomplete="off" /></label>' +
        '<div class="ff-hint">改名后预算页签、记账成员、报表和合并汇总都会同步更新；历史流水归属不变。</div>' +
        '<div class="ff-modal-foot"><button class="ot-btn ghost" id="ffRenameCancel">取消</button><button class="ot-btn primary" id="ffRenameSave">保存</button></div>' +
      '</div>';
    mask.hidden = false;
    var inp = $('#ffRenameInput');
    function submit() {
      var nv = inp.value.trim();
      if (!nv) { toast('成员名称不能为空'); inp.focus(); return; }
      if (nv === cur.name) { closeModal(); return; }
      if (!C.renameMember(d, id, nv)) { toast('已有同名成员，换个名字吧'); inp.focus(); return; }
      save(); closeModal(); showView(view); toast('成员名称已改为「' + nv + '」');
    }
    $('#ffRenameClose').onclick = closeModal;
    $('#ffRenameCancel').onclick = closeModal;
    $('#ffRenameSave').onclick = submit;
    inp.onkeydown = function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
    };
    setTimeout(function () { inp.focus(); inp.select(); }, 50);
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
        '<div class="ff-card-h"><h3>收支趋势</h3><select id="ffRepYear" class="ff-sel">' + yrs.map(function (yr) { return '<option value="' + yr + '"' + (yr === reportYear ? ' selected' : '') + '>' + yr + ' 年</option>'; }).join('') + '</select></div>' +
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
      '<section class="ff-card" id="ffMemberCard"><div class="ff-card-h"><h3>家庭成员</h3><span class="ff-mini">预算与记账按成员分开，合并看全家</span></div>' +
        '<div class="ff-mem-row">' + d.members.map(function (m) {
          return '<label class="ff-field ff-mem-item"><span>成员名称</span><input class="ff-input" data-memname="' + esc(m.id) + '" value="' + esc(m.name) + '" maxlength="10" /></label>';
        }).join('') + '<button class="ot-btn primary" id="ffSaveMembers">保存成员</button></div>' +
      '</section>' +
      '<section class="ff-card" id="ffCatCard"><div class="ff-card-h"><h3>分类管理</h3><span class="ff-mini">可改名 / 删除 / 新增；改名不影响历史流水</span></div>' +
        '<div class="ff-cat-manage">' + ['expense', 'income'].map(function (tp) {
          var list = C.allCats(d, tp);
          return '<div class="ff-cm-col"><b>' + (tp === 'expense' ? '支出分类' : '收入分类') + '<i class="ff-cm-count">' + list.length + '</i></b>' +
            '<div class="ff-cm-list">' + list.map(function (c, i) {
              return '<div class="ff-cm-row"><i class="ff-cm-dot" style="background:' + catVar(tp, c.id, i) + '"></i>' +
                '<input class="ff-cm-in" data-catname="' + esc(tp + ':' + c.id) + '" value="' + esc(c.name) + '" maxlength="12" />' +
                '<button class="ff-cm-del" data-delcat="' + esc(tp + ':' + c.id) + '" title="删除这个分类">删</button></div>';
            }).join('') + '</div>' +
            '<div class="ff-cm-add"><input class="ff-input" data-newcat="' + tp + '" placeholder="新增分类名称" maxlength="12" /><button class="ot-btn ghost" data-addcat="' + tp + '">添加</button></div>' +
          '</div>';
        }).join('') + '</div>' +
        '<div class="ff-cat-save-row"><button class="ot-btn primary" id="ffSaveCats">保存分类改名</button><span class="ff-hint ff-mini">有流水用到的分类会被拦下不能删。</span></div>' +
      '</section>' +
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
      '<section class="ff-card"><div class="ff-card-h"><h3>周期记账</h3><span class="ff-mini">房租 / 订阅 / 固定工资，自动记账</span></div>' +
        '<div class="ff-rec-list" id="ffRecList">' + (d.recurring.length ? d.recurring.map(function (r) {
          return '<div class="ff-rec"><span>' + esc(C.memberName(d, r.member)) + ' · ' + (r.type === 'income' ? '收' : '支') + ' · ' + esc(C.catName(d, r.type, r.cat)) + ' · ' + esc(C.accountName(d, r.account)) + '</span>' +
            '<b>' + money(r.amount) + ' / 每月 ' + r.day + ' 日</b><button data-delrec="' + r.id + '">删除</button></div>';
        }).join('') : '<div class="ff-empty ff-empty-s">暂无周期记账</div>') + '</div>' +
        '<div class="ff-rec-add">' +
          '<select id="ffRecType" class="ff-input"><option value="expense">支出</option><option value="income">收入</option></select>' +
          '<select id="ffRecMember" class="ff-input">' + d.members.map(function (m) { return '<option value="' + esc(m.id) + '">' + esc(m.name) + '</option>'; }).join('') + '</select>' +
          '<select id="ffRecCat" class="ff-input">' + C.allCats(d, 'expense').map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>'; }).join('') + '</select>' +
          '<input id="ffRecAmt" class="ff-input" type="number" step="0.01" placeholder="金额" />' +
          '<select id="ffRecAcc" class="ff-input">' + d.accounts.map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(a.name) + '</option>'; }).join('') + '</select>' +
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
    // 成员改名
    $('#ffSaveMembers').onclick = function () {
      var bad = false, changed = 0;
      $$('[data-memname]').forEach(function (inp) {
        var id = inp.getAttribute('data-memname');
        var nv = inp.value.trim();
        var cur = d.members.filter(function (m) { return m.id === id; })[0];
        if (!cur) return;
        if (!nv) { bad = true; return; }
        if (nv !== cur.name) { if (C.renameMember(d, id, nv)) changed++; else bad = true; }
      });
      if (bad) { toast('成员名称不能为空或重名'); }
      if (changed) { save(); toast('成员已更新'); }
      renderSetting(host);
    };
    $('#ffMemberCard').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.closest('[data-memname]')) { e.preventDefault(); $('#ffSaveMembers').click(); }
    });

    // 分类：添加 / 删除 / 改名
    $('#ffCatCard').onclick = function (e) {
      var add = e.target.closest('[data-addcat]'), del = e.target.closest('[data-delcat]');
      if (add) {
        var tp = add.getAttribute('data-addcat'), inp = root.querySelector('[data-newcat="' + tp + '"]');
        if (inp && C.addCat(d, tp, inp.value)) { save(); renderSetting(host); toast('分类已添加'); }
        else toast('分类名为空、重复，或数量已达上限');
      } else if (del) {
        var parts = del.getAttribute('data-delcat').split(':');
        var id = parts.slice(1).join(':');
        var nm = C.catName(d, parts[0], id);
        if (!confirm('删除分类「' + nm + '」？该分类下的预算设置会一并清除。')) return;
        if (C.delCat(d, parts[0], id)) { save(); renderSetting(host); toast('分类已删除'); }
        else toast('至少保留一个分类，且有流水的分类不能删除');
      }
    };
    $('#ffCatCard').addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var ni = e.target.closest('[data-newcat]');
      if (ni) {
        e.preventDefault();
        var btn = root.querySelector('[data-addcat="' + ni.getAttribute('data-newcat') + '"]');
        if (btn) btn.click();
      } else if (e.target.closest('[data-catname]')) {
        e.preventDefault(); $('#ffSaveCats').click();
      }
    });
    $('#ffSaveCats').onclick = function () {
      var changed = 0, dup = false, empty = false;
      $$('[data-catname]').forEach(function (inp) {
        var p = inp.getAttribute('data-catname').split(':');
        var tp = p[0], id = p.slice(1).join(':');
        var cur = C.allCats(d, tp).filter(function (c) { return c.id === id; })[0];
        if (!cur) return;
        var nv = inp.value.trim();
        if (!nv) { empty = true; return; }
        if (nv !== cur.name) { if (C.updateCat(d, tp, id, nv)) changed++; else dup = true; }
      });
      if (changed) save();
      renderSetting(host);
      toast(dup ? '有重名分类未修改' : empty ? '分类名不能为空' : changed ? '已更新 ' + changed + ' 个分类' : '没有修改');
    };

    // 账户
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

    // 周期记账
    $('#ffRecType').onchange = syncRecCats;
    $('#ffAddRec').onclick = function () {
      var amt = C.num($('#ffRecAmt').value);
      if (amt <= 0) { toast('请填写周期金额'); return; }
      d.recurring.push({ id: C.uid(), type: $('#ffRecType').value, member: $('#ffRecMember').value,
        cat: $('#ffRecCat').value, amount: amt, account: $('#ffRecAcc').value,
        day: Math.max(1, Math.min(28, +$('#ffRecDay').value || 1)), note: '周期' });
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
      $('#ffRecCat').innerHTML = C.allCats(d, tp).map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>'; }).join('');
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
  function firstCat(type) {
    var list = C.allCats(d, type);
    return list.length ? list[0].id : '';
  }
  function openAdd(txn) {
    editingId = txn ? txn.id : null;
    var t = txn || { type: 'expense', amount: '', cat: firstCat('expense'), account: d.accounts[0].id, toAccount: '', date: C.today(), note: '', member: d.members[0].id };
    if (!t.member) t.member = d.members[0].id;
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
        '<div class="ff-form-row ff-form-row-3">' +
          '<label class="ff-field"><span>成员</span><select id="ffMember" class="ff-input">' + d.members.map(function (m) { return '<option value="' + esc(m.id) + '"' + (m.id === t.member ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('') + '</select></label>' +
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
      $('#ffCatWrap').innerHTML = catPicker(tp, tp === 'income' ? firstCat('income') : firstCat('expense'));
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
    if (!list.some(function (c) { return c.id === current; })) current = list.length ? list[0].id : '';
    return '<div class="ff-cat-grid">' + list.map(function (c, i) {
      return '<button class="ff-cat' + (c.id === current ? ' on' : '') + '" data-cat="' + esc(c.id) + '"><i style="background:' + catVar(type, c.id, i) + '"></i>' + esc(c.name) + '</button>';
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
      cat: type === 'transfer' ? 'transfer' : (catBtn ? catBtn.getAttribute('data-cat') : firstCat(type === 'income' ? 'income' : 'expense')),
      member: $('#ffMember').value,
      account: $('#ffAccount').value, toAccount: type === 'transfer' ? $('#ffToAccount').value : '',
      date: date, note: $('#ffNote').value.trim()
    };
    var isEdit = !!editingId;
    if (editingId) C.updateTxn(d, editingId, payload);
    else C.addTxn(d, payload);
    save(); closeModal(); showView(view); toast(isEdit ? '已保存修改' : '已记账');
  }
  function closeModal() { var m = $('#ffMask'); if (m) { m.hidden = true; m.innerHTML = ''; } }

  window.TQFamFin = {
    render: render,
    _debug: {
      data: function () { return d; },
      setData: function (x) { d = C.norm(x); budgetMember = d.members[0].id; save(); },
      core: C,
      view: function () { return view; },
      showView: showView,
      openAdd: openAdd,
      filtered: filtered,
      budgetMember: function () { return budgetMember; }
    }
  };
})();
