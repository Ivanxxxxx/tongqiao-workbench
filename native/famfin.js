/* 统侨科工作台 · 家庭账本 UI v62
 * 家庭年度预算 + 日常记账二合一。6 个视图：总览 / 明细 / 预算 / 计划 / 报表 / 设置。
 * v62：信息架构纠正（按用户口径）：预算就是预算，计划另开一页，还款是预算项的一种：
 *      · 「预算」页 = 只做预算编制：页面标题、tab 都回到「预算」；还款不再单独开一块，
 *        固定还款直接列进「每月固定」清单、当月还款列进各月清单，跟普通预算项并排；
 *      · 新增预算项弹窗顶部可选「是不是还款」：开销预算 / 还款（房贷/车贷/信用卡），还款表单也能切回开销预算；
 *      · 新增「计划」页（tab 在预算后面）：还款计划（全年应还/已还/待还 + 还款项 + 各月到期安排）
 *        + 开销计划（预算里的开销事项按 12 个月摊开，每月合计与逐项金额）；
 *      · 总览页保留还款提醒中心（本月应还 / 下一笔到期 / 统计 / 标注已还）；
 *      · 版本 v62，数据口径不变（还款仍按年归属、计入预算合计）。
 * v61：信息架构初版（总览=还款提醒看板 / 预算页曾改名为计划页）——v62 已纠正：
 *      预算页恢复本名与编制职责，计划页改为新增的独立页签。
 * v60：还款展示改为「本月优先」+ UI 重设计（像素君）：
 *      · 还款卡顶部新增「本月应还」焦点条——几月就显示这个月该还多少，当月无还款也不空白（改成本年待还概览）；
 *      · 「各月不同」的还款在行内铺开 12 个月金额条（金额与月份一一对应、当月高亮），不再只写「各月不同」；
 *      · 全部走主题令牌，10 套主题一致；行内金额条响应式（桌面 12 列 / 窄屏 6 列）。
 * v59：还款改为按年归属（与预算 plans[year] 一致）：每笔还款带 year，切到别的年份不显示、不计入；
 *      还款卡 / 下次还款 / 总览提醒都只看当前年，弹窗标注归属年份；老数据 norm 时自动归到当前预算年。
 * v58：预算页信息降噪与收纳（不改数据口径，核心仍是 v57）：
 *      · 顶部 KPI「全年预算合计」拆解为「预算事项 + 还款」等式与占比条，一眼确认还款已计入总预算；
 *      · 还款卡精简：默认只看下次还款 + 一行统计，还款项列表与 12 月还款安排收进「还款明细」折叠区；
 *      · 各月清单改为 12 个月份手风琴卡片（桌面两列），默认只展开当前月，点柱状条自动展开对应月份；
 *      · 合并视图的「每月支出分布 / 按分类汇总」两张长表收进一个标签页卡片；
 *      · 副标题与说明文案缩短，总览预算脚注拆成「预算构成（事项 + 还款）」+「成员」两行。
 * v57：预算页新增「还款提醒」：每月几号还款、每月还多少可自定义（房贷/车贷/信用卡），
 *      还款金额并入预算（各月/全年合计、月度柱状条、合并表、执行情况均含还款），
 *      各月清单里显示当月还款行并可标记已还；总览页到期前出现还款提醒横幅。
 * v56：账本数据（预算/流水/账户/分类）接入云端同步，换电脑/换浏览器自动恢复；设置页显示同步状态。
 * v55：预算编制重做为「按事项规划」：单次某月 / 每月固定 / 多个月份 / 按月自填 四种发生方式，
 *      不再强制每月每类都填；预算页按月列出当月要花的钱，两人各自一份并合并看全年盘子。
 * v54：预算页可直接点击铅笔 / 双击页签修改成员名称（全站联动）。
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
  // v58：预算页折叠/标签页状态（跨重绘保留，避免标记已还后折叠区弹回）
  var bUi = { repayOpen: false, months: {}, mergeTab: 'month' };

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
        '<p>预算页编制全年开销；计划页看还款计划与开销计划；总览页看到期提醒与执行进度。</p></div>' +
        '<button class="ot-btn primary ff-add" id="ffAdd">＋ 记一笔</button></div>' +

        '<nav class="ff-tabs" id="ffTabs">' +
          [['dash', '总览'], ['list', '明细'], ['budget', '预算'], ['plan', '计划'], ['report', '报表'], ['setting', '设置']]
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
    else if (v === 'plan') renderPlan(host);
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

        dashRepayBoardHtml(y) +

        '<section class="ff-card ff-span2" id="ffBudgetCard">' +
          '<div class="ff-card-h"><h3>年度预算执行</h3><span class="ff-mini">' + y + ' 年 · 两人合并</span></div>' +
          budgetBar('年度总预算（两人合并）', bp.used, bp.annual, bp.annualPct) +
          budgetBar('本月预算 · ' + bp.curYm.slice(5) + ' 月', bp.monthUsed, bp.monthly, bp.monthPct) +
          (bp.annual > 0
            ? '<div class="ff-budget-foot">' +
                (bp.remain >= 0 ? '本年度还可支出 <b class="ff-up">' + money(bp.remain) + '</b>' : '已超预算 <b class="ff-down">' + money(-bp.remain) + '</b>') +
                ' · 预算构成：事项 ' + money(C.num(bp.annual) - C.num(bp.repayAnnual)) +
                (bp.repayAnnual > 0 ? ' + 含还款 ' + money(bp.repayAnnual) + '（已还 ' + money(bp.repayPaid) + '）' : '') +
                '</div><div class="ff-budget-foot ff-budget-mem">' +
                mg.perMember.map(function (p) { return esc(p.name) + ' 全年 ' + money(p.annual); }).join(' / ') +
                '</div>'
            : '<div class="ff-budget-foot ff-hint">还没设预算？到「预算」页按事项列一列，这里就会显示执行进度。</div>') +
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
    // v61：总览还款看板的交互（提醒与跟踪都在总览，编制在计划页）
    var board = $('#ffDashRepayBoard');
    if (board) {
      board.addEventListener('click', function (e) {
        var go = e.target.closest('#ffDashRepayGo, #ffDashRepayAdd');
        if (go) {
          // v62：提醒在总览；还款计划与开销计划在「计划」页，新增/修改在「计划」或「预算」里做
          if (go.id === 'ffDashRepayAdd') { openRepayItem(null, { member: budgetMember !== 'all' ? budgetMember : '', year: new Date().getFullYear() }); return; }
          showView('plan');
          return;
        }
        var rt = e.target.closest('[data-rtoggle]');
        if (rt) {
          var more = document.getElementById('ffRepayMore');
          var ropen = !(rt.getAttribute('aria-expanded') === 'true');
          bUi.repayOpen = ropen;
          rt.setAttribute('aria-expanded', ropen ? 'true' : 'false');
          if (more) more.hidden = !ropen;
          return;
        }
        var tg = e.target.closest('[data-rptoggle]');
        if (tg) { toggleRepayPaid(tg.getAttribute('data-rptoggle'), tg.getAttribute('data-rpym')); return; }
        var ed = e.target.closest('[data-editrep]');
        if (ed) {
          var r = C.repaymentList(d, new Date().getFullYear()).filter(function (x) { return x.id === ed.getAttribute('data-editrep'); })[0];
          if (r) openRepayItem(r, {});
          return;
        }
        var del = e.target.closest('[data-delrep]');
        if (del) {
          var rd = C.repaymentList(d, new Date().getFullYear()).filter(function (x) { return x.id === del.getAttribute('data-delrep'); })[0];
          if (!rd) return;
          if (!confirm('删除还款「' + rd.name + '」？该还款的已还记录也会一并清除。')) return;
          C.delRepayment(d, rd.id); save(); showView('dash'); toast('还款已删除');
        }
      });
    }
  }

  // v61：总览页 = 还款提醒中心。本月应还 / 下次到期 / 全年进度 / 各月安排，提醒与跟踪都在这。
  // 提醒只看真实当年归属的还款，不跨年捞下一年。
  function dashRepayBoardHtml(y) {
    var yy = new Date().getFullYear();
    var rp = C.repaymentPlan(d, yy);
    var nowD = new Date(), cm = nowD.getMonth() + 1;
    var head = '<div class="ff-rp-board-h">' +
      '<div class="ff-rp-board-t"><span class="ff-rp-board-ico" aria-hidden="true">' + ICO_BELL + '</span>' +
        '<div><h3>还款提醒 <span class="ff-rp-chip">' + yy + ' 年</span></h3>' +
        '<p>本月该还多少、几号到期、全年还差多少，一眼看清。要调整还款计划，到「计划」页看。</p></div></div>' +
      '<button type="button" class="ot-btn ghost ff-btn-sm" id="ffDashRepayGo">去计划页 →</button>' +
    '</div>';

    var body = '';
    if (!rp.itemCount) {
      body = '<div class="ff-rp-board-empty">' +
        '<div class="ff-rp-board-empty-t"><b>' + yy + ' 年还没有设置还款</b>' +
        '<span>房贷、车贷、信用卡这类每月固定要还的钱，点下面添加，或在「预算」页新增预算项时选「还款」；这里会按月提醒，并自动计入预算。</span></div>' +
        '<button type="button" class="ot-btn primary ff-btn-sm" id="ffDashRepayAdd">＋ 添加还款</button>' +
      '</div>';
    } else {
      var thisMo = rp.months[cm - 1];
      var thisTotal = thisMo ? thisMo.total : 0;
      var thisItems = thisMo ? thisMo.items : [];
      var monthLine = thisItems.length
        ? thisItems.map(function (x) { return esc(x.name) + ' ' + money(x.amount); }).join(' · ')
        : (rp.unpaidCount > 0 ? '本月无需还款 · 本年还有 ' + rp.unpaidCount + ' 期待还 ' + money(rp.unpaidAnnual) : '本年还款已全部标记完成');
      body += '<div class="ff-rp-now' + (thisTotal > 0 ? ' has' : '') + '" id="ffRepayNow" aria-label="' + cm + ' 月应还 ' + money(thisTotal) + '">' +
        '<div class="ff-rp-now-m"><b>' + cm + '</b><small>月</small><em>本月应还</em></div>' +
        '<div class="ff-rp-now-v"><b>' + (thisTotal > 0 ? money(thisTotal) : '本月无需还款') + '</b>' +
          '<i>' + esc(monthLine) + '</i></div>' +
      '</div>';

      var up = C.repaymentUpcoming(d, C.today(), 1, '', yy), nx = up[0] || null;
      if (nx) {
        var nxSub = [C.memberName(d, nx.member)];
        if (nx.note) nxSub.push(nx.note);
        body += '<div class="ff-rp-hero' + (nx.overdue ? ' over' : '') + '" id="ffRepayNext">' +
          '<div class="ff-rp-hero-date"><b>' + (+nx.ym.slice(5, 7)) + '<small>月</small>' + nx.day + '<small>日</small></b><em>' + dueWhenText(nx) + '</em></div>' +
          '<div class="ff-rp-hero-main"><span>下一笔到期</span><b>' + esc(nx.name) + '</b><i>' + esc(nxSub.join(' · ')) + '</i></div>' +
          '<div class="ff-rp-hero-r"><b>' + money(nx.amount) + '</b>' +
            '<button type="button" class="ot-btn ghost ff-rp-paybtn" data-rptoggle="' + esc(nx.repId) + '" data-rpym="' + esc(nx.ym) + '">标记已还</button></div>' +
        '</div>';
      }

      body += '<div class="ff-rp-stats">' +
        '<div class="ff-rp-stat"><span>本年应还</span><b>' + money(rp.annual) + '</b><i>' + rp.count + ' 期</i></div>' +
        '<div class="ff-rp-stat ok"><span>已还</span><b>' + money(rp.paidAnnual) + '</b><i>' + rp.paidCount + ' 期</i></div>' +
        '<div class="ff-rp-stat"><span>待还</span><b>' + money(rp.unpaidAnnual) + '</b><i>' + rp.unpaidCount + ' 期</i></div>' +
      '</div>';

      var open = !!bUi.repayOpen;
      body += '<button type="button" class="ff-fold-btn ff-rp-toggle" id="ffRepayToggle" data-rtoggle="1" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="ffRepayMore">' +
        '<span class="ff-fold-txt">各月还款明细<span class="ff-fold-n">' + rp.itemCount + ' 笔 · 可在这里标记已还</span></span>' +
        '<span class="ff-fold-ico" aria-hidden="true">' + ICO_CHEV + '</span></button>';
      body += '<div class="ff-rp-more" id="ffRepayMore"' + (open ? '' : ' hidden') + '>' +
        '<div class="ff-rp-list" id="ffRepayList">' + rp.items.map(function (it) { return repayItemRowHtml(it, yy); }).join('') + '</div>' +
        '<div class="ff-rp-grid-h"><b>各月到期安排</b><span>' + yy + ' 年 · 点某笔可标记已还</span></div>' +
        '<div class="ff-rp-grid" id="ffRepayGrid">' + repayGridHtml(rp, yy) + '</div>' +
      '</div>';
    }
    return '<section class="ff-card ff-rp-board ff-span2" id="ffDashRepayBoard">' + head + body + '</section>';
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

  // ================= 预算编制（按事项规划，年度计划项） =================
  function budgetYears(y) {
    var years = [], cur = new Date().getFullYear();
    for (var i = cur - 1; i <= cur + 3; i++) years.push(i);
    if (years.indexOf(y) < 0) years.push(y);
    Object.keys(d.budgets.plans || {}).forEach(function (k) { var n = +k; if (years.indexOf(n) < 0) years.push(n); });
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

  var ICO_CHEV = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"></path></svg>';
  var ICO_EDIT = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>';
  var ICO_DEL = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"></path><path d="M8 6V4h8v2"></path><path d="M19 6l-1 14H6L5 6"></path><path d="M10 11v6M14 11v6"></path></svg>';

  function memberColor(i) { return ['var(--brand)', 'var(--blue)', 'var(--mint)', 'var(--amber)'][i % 4]; }

  function shortMoney(n) {
    n = C.num(n);
    if (!n) return '—';
    if (n >= 10000) {
      var w = Math.round(n / 1000) / 10;
      return '¥' + (w % 1 === 0 ? w.toFixed(0) : w.toFixed(1)) + '万';
    }
    return '¥' + (Math.round(n) === n ? Math.round(n).toLocaleString('zh-CN') : Math.round(n).toLocaleString('zh-CN'));
  }

  function peakOfMonths(arr) {
    var peak = { m: 0, total: 0 };
    (arr || []).forEach(function (v, i) { if (v > peak.total) peak = { m: i + 1, total: v }; });
    return peak;
  }

  function modeLabel(it) {
    return { once: '单次', monthly: '每月', multi: '多个月份', custom: '分月自定' }[it.mode] || '单次';
  }
  function modeDetail(it) {
    if (it.mode === 'once') return it.month + '月一次';
    if (it.mode === 'monthly') return (it.from === 1 && it.to === 12) ? '1-12月 每月' : (it.from + '-' + it.to + '月 每月');
    if (it.mode === 'multi') return (it.months || []).length ? it.months.join('、') + '月 各一次' : '未选月份';
    var ks = Object.keys(it.amounts || {}).map(Number).sort(function (a, b) { return a - b; });
    return ks.length ? ks.join('、') + '月（金额不同）' : '未填月份';
  }

  function catColorOf(catId) {
    var list = C.allCats(d, 'expense'), idx = 0;
    for (var i = 0; i < list.length; i++) if (list[i].id === catId) { idx = i; break; }
    return catVar('expense', catId, idx);
  }

  function renderBudget(host) {
    var y = d.budgets.year || new Date().getFullYear();
    var years = budgetYears(y);
    var mid = budgetMember;
    if (mid !== 'all' && !d.members.some(function (m) { return m.id === mid; })) mid = d.members[0].id;
    var isAll = mid === 'all';
    var plan = C.budgetPlan(d, y);
    var label = isAll ? '全家合并' : C.memberName(d, mid);
    var myPlan = null;
    if (!isAll) {
      for (var i = 0; i < plan.byMember.length; i++) if (plan.byMember[i].id === mid) myPlan = plan.byMember[i];
      if (!myPlan) myPlan = { id: mid, name: label, annual: 0, months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], itemCount: 0, count: 0 };
    }
    var annual = isAll ? plan.annual : myPlan.annual;
    var itemCount = isAll ? plan.itemCount : myPlan.itemCount;
    var repayAnnual = isAll ? plan.repayAnnual : (myPlan.repayAnnual || 0);
    var repayItems = isAll ? plan.repayItemCount : (myPlan.repayItemCount || 0);
    var peak = isAll ? plan.peak : peakOfMonths(myPlan.months);
    var avg = C.num(annual) / 12;
    var prevCount = (C.planItems(d, y - 1, isAll ? '' : mid)).length;

    var yearSel = '<select id="ffBudgetYear" class="ff-sel">' + years.map(function (yr) {
      return '<option value="' + yr + '"' + (yr === y ? ' selected' : '') + '>' + yr + ' 年</option>';
    }).join('') + '</select>';

    // v58：全年合计直接拆成「预算事项 + 还款」等式，一眼确认还款已计入总预算
    var itemsAnnual = Math.round((C.num(annual) - C.num(repayAnnual)) * 100) / 100;
    var repayPct = annual > 0 ? Math.round(C.num(repayAnnual) / C.num(annual) * 1000) / 10 : 0;
    var heroMix = repayAnnual > 0
      ? '<div class="ff-bk-mix" title="预算事项 ' + money(itemsAnnual) + ' + 还款 ' + money(repayAnnual) + ' = 全年合计 ' + money(annual) + '"><i class="ff-bk-mx-a" style="width:' + (100 - repayPct) + '%"></i><i class="ff-bk-mx-r" style="width:' + repayPct + '%"></i></div>' +
        '<small class="ff-bk-eq">事项 ' + money(itemsAnnual) + ' + 还款 ' + money(repayAnnual) + '</small>'
      : '';
    var kpis =
      '<div class="ff-bk-row">' +
        '<div class="ff-bk ff-bk-hero"><span>全年预算合计</span><b>' + money(annual) + '</b><i>' + (repayAnnual > 0 ? '含还款 ' + money(repayAnnual) : (isAll ? '两人合计' : esc(label) + ' 全年')) + '</i>' + heroMix + '</div>' +
        '<div class="ff-bk"><span>预算事项</span><b>' + itemCount + ' <small>项</small></b><i>' + (repayItems > 0 ? '另有 ' + repayItems + ' 笔还款' : (isAll ? '两人共 ' + plan.items.length + ' 项' : '按事项自由规划')) + '</i></div>' +
        '<div class="ff-bk"><span>平均每月</span><b>' + money(avg) + '</b><i>全年 ÷ 12</i></div>' +
        '<div class="ff-bk"><span>最高月份</span><b>' + (peak.total > 0 ? peak.m + ' 月' : '—') + '</b><i>' + (peak.total > 0 ? money(peak.total) : '还没有安排') + '</i></div>' +
      '</div>';

    var prevDisabled = prevCount === 0;
    var tools =
      '<div class="ff-bp-tools">' +
        '<span class="ff-tool-lab">年度</span>' + yearSel +
        '<button class="ot-btn primary ff-bp-add" id="ffAddItem">＋ 新增预算项</button>' +
        '<button class="ot-btn ghost ff-btn-sm" id="ffAddRepay">＋ 添加还款</button>' +
        '<span class="ff-tool-gap"></span>' +
        '<button class="ot-btn ghost ff-btn-sm" id="ffCopyPrev"' + (prevDisabled ? ' disabled title="上一年没有可沿用的预算"' : '') + '>沿用 ' + (y - 1) + '</button>' +
        (itemCount > 0 ? '<button class="ot-btn ghost ff-btn-sm" id="ffClearYear">清空本年</button>' : '') +
      '</div>';

    var head =
      '<section class="ff-card" id="ffBudgetMainCard">' +
        '<div class="ff-card-h ff-bp-head"><div><h3>年度预算 · ' + esc(label) + '</h3>' +
          '<p class="ff-bp-sub">' + (isAll ? '两人的预算合并（含每月还款），就是全家一年的预算盘子。' : '按事项编制这一年的预算：哪个月花、花多少。还款也是一种预算项——点「新增预算项」时选「还款」就能添加。') + '</p></div>' +
          memberTabsHtml(mid) +
        '</div>' +
        tools + kpis +
        monthStripHtml(plan, mid, isAll) +
      '</section>';

    var body;
    if (isAll) body = mergePlanHtml(plan);
    else body = memberPlanHtml(plan, myPlan, mid, y);

    var bp = C.budgetProgress(d, y, isAll ? '' : mid);
    host.innerHTML = '<div id="ffPlanRoot">' + head + body +
      '<section class="ff-card" id="ffBudgetExec">' + execInner(bp, label) + '</section>' + '</div>';

    bindBudget(host, y, mid, isAll);
    bindRepay();
  }

  // 12 个月柱状条（成员视图单色；合并视图按成员堆叠）
  function monthStripHtml(plan, mid, isAll) {
    var mp = null, vals, max = 1;
    if (isAll) {
      vals = plan.monthTotals;
      vals.forEach(function (v) { if (v > max) max = v; });
    } else {
      for (var i = 0; i < plan.byMember.length; i++) if (plan.byMember[i].id === mid) mp = plan.byMember[i];
      vals = mp ? mp.months : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      vals.forEach(function (v) { if (v > max) max = v; });
    }
    var cols = vals.map(function (v, i) {
      var m = i + 1, bars = '';
      if (isAll) {
        d.members.forEach(function (mem, mi) {
          var mv = (plan.months[i].byMember[mem.id] || 0);
          if (mv > 0) bars += '<i style="height:' + (mv / max * 100).toFixed(1) + '%;background:' + memberColor(mi) + '" title="' + esc(mem.name) + ' ' + money(mv) + '"></i>';
        });
      } else if (v > 0) {
        bars = '<i style="height:' + (v / max * 100).toFixed(1) + '%"></i>';
      }
      return '<div class="ff-msc' + (v > 0 ? ' has' : '') + (isAll ? '' : ' act') + '"' + (isAll ? '' : ' data-jumpm="' + m + '" role="button" tabindex="0"') +
        ' title="' + m + '月 ' + (v > 0 ? money(v) : '未安排') + '">' +
        '<div class="ff-msc-bars">' + bars + '</div>' +
        '<em class="ff-msc-amt">' + (v > 0 ? shortMoney(v) : '—') + '</em>' +
        '<span class="ff-msc-m">' + m + '月</span>' +
      '</div>';
    }).join('');
    var legend = '';
    if (isAll) {
      legend = '<div class="ff-ms-legend">' + d.members.map(function (mem, mi) {
        return '<span><i style="background:' + memberColor(mi) + '"></i>' + esc(mem.name) + '</span>';
      }).join('') + '<span class="ff-ms-legend-tip">点月份柱可查看该月明细</span></div>';
    } else {
      legend = '<div class="ff-ms-legend"><span class="ff-ms-legend-tip">柱高 = 当月计划支出（含每月还款）；点某个月可跳到该月清单，没安排的月份点了直接加一项</span></div>';
    }
    return '<div class="ff-ms-wrap"><div class="ff-ms-strip" id="ffMonthStrip">' + cols + '</div>' + legend + '</div>';
  }

  // 成员视图（v58）：每月固定（紧凑）+ 12 个月份手风琴卡片（默认只展开当前月）
  function memberPlanHtml(plan, mp, mid, y) {
    var items = C.memberPlan(d, y, mid);
    var rp = C.repaymentPlan(d, y, mid);
    var repByMonth = {};
    for (var rm = 1; rm <= 12; rm++) repByMonth[rm] = rp.months[rm - 1].items;
    if (!items.length && !rp.count) {
      return '<section class="ff-card ff-bp-empty" id="ffPlanEmpty">' +
        '<div class="ff-bp-empty-ico" aria-hidden="true"><svg viewBox="0 0 48 48" width="42" height="42" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="10" width="36" height="32" rx="6"></rect><path d="M6 19h36M15 6v8M33 6v8"></path><path d="M24 26v10M19 31h10"></path></svg></div>' +
        '<h3>还没有给「' + esc(C.memberName(d, mid)) + '」做预算</h3>' +
        '<p>把预计要花的钱按「事项」列出来就行：3 月物业费、5 月去旅游、每月生活费多少……<br />哪个月有开销就安排哪个月，不用每个月每类都填。</p>' +
        '<div class="ff-bp-empty-act">' +
          '<button class="ot-btn primary" data-addbitem="1">＋ 新增第一项</button>' +
          '<button class="ot-btn ghost" data-addbitem="1" data-mode="monthly">＋ 添加每月固定开销</button>' +
        '</div>' +
        '<div class="ff-bp-empty-ex"><span>比如：</span><i>物业费 · 3月 · ¥2,400</i><i>旅游 · 5月、10月 · 每次 ¥5,000</i><i>生活费 · 1-12月每月 · ¥2,000</i></div>' +
      '</section>';
    }
    var fixed = items.filter(function (x) { return x.item.mode === 'monthly'; });
    var occ = items.filter(function (x) { return x.item.mode !== 'monthly'; });
    var monthMap = {};
    for (var m = 1; m <= 12; m++) monthMap[m] = [];
    occ.forEach(function (x) {
      for (var i = 0; i < 12; i++) if (x.plan.months[i] > 0) monthMap[i + 1].push({ item: x.item, amount: x.plan.months[i], total: x.plan.total });
    });
    var nowD = new Date(), curY = nowD.getFullYear(), curM = nowD.getMonth() + 1;
    function isOpen(mo) { return bUi.months.hasOwnProperty(mo) ? !!bUi.months[mo] : (y === curY && mo === curM); }

    // v62：还款项直接融进「每月固定」清单，跟预算项并排，不再单独开一块还款区
    var fixedReps = rp.items.filter(function (it) { return it.mode !== 'custom'; });
    var html = '';
    if (fixed.length || fixedReps.length) {
      var fixedPer = 0;
      fixed.forEach(function (x) { fixedPer += C.num(x.item.amount); });
      fixedReps.forEach(function (it) { fixedPer += C.num(it.amount); });
      fixedPer = Math.round(fixedPer * 100) / 100;
      html += '<section class="ff-plan-sec ff-plan-fixed" id="ffPlanFixed">' +
        '<div class="ff-plan-sec-h"><div class="ff-plan-sec-t"><b>每月固定</b><span>' + (fixed.length + fixedReps.length) + ' 项 · 每月 ' + money(fixedPer) + '（自动算进每个月）</span></div>' +
          '<button class="ff-plan-addlink" type="button" data-addbitem="1" data-mode="monthly">＋ 添加</button></div>' +
        '<div class="ff-plan-list">' + fixed.map(function (x) {
          return itemRowHtml({ item: x.item, amount: x.item.amount, total: x.plan.total, fixedView: true });
        }).join('') + fixedReps.map(function (it) { return repayItemRowHtml(it, y); }).join('') + '</div></section>';
    }

    var monthHtml = '', plannedCount = 0;
    for (var mo = 1; mo <= 12; mo++) {
      var list = monthMap[mo], reps = repByMonth[mo] || [];
      if (!list.length && !reps.length) continue;
      plannedCount++;
      var open = isOpen(mo);
      var tot = mp.months[mo - 1] || 0;
      var fixedTot = 0;
      fixed.forEach(function (x) { fixedTot = C.num(fixedTot) + (x.plan.months[mo - 1] || 0); });
      fixedTot = Math.round(fixedTot * 100) / 100;
      var repayTot = rp.months[mo - 1].total;
      var occTot = C.num(tot) - fixedTot - repayTot;
      var parts = [];
      if (fixedTot > 0.005) parts.push('固定 ' + money(fixedTot));
      if (occTot > 0.005) parts.push('事项 ' + money(occTot));
      if (repayTot > 0.005) parts.push('还款 ' + money(repayTot));
      var splitTxt = '';
      if (parts.length === 1 && fixedTot > 0.005) splitTxt = '均为每月固定';
      else if (parts.length) splitTxt = '含' + parts.join(' + ');
      monthHtml += '<section class="ff-plan-month' + (open ? ' open' : '') + '" data-pmonth="' + mo + '" id="ffPm' + mo + '">' +
        '<div class="ff-plan-mh">' +
          '<button type="button" class="ff-pm-btn" data-pmtoggle="' + mo + '" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="ffPmPanel' + mo + '">' +
            '<span class="ff-pm-chev" aria-hidden="true">' + ICO_CHEV + '</span>' +
            '<span class="ff-pm-title"><span class="ff-pm-no">' + mo + ' 月</span>' +
              '<span class="ff-pm-tot">本月计划 <b>' + money(tot) + '</b></span>' +
              (splitTxt ? '<span class="ff-pm-split">' + splitTxt + '</span>' : '') +
            '</span>' +
          '</button>' +
          '<button class="ff-plan-addlink" type="button" data-addbitem="1" data-month="' + mo + '">＋ 加一笔</button>' +
        '</div>' +
        '<div class="ff-plan-list" id="ffPmPanel' + mo + '"' + (open ? '' : ' hidden') + '>' +
          list.map(function (x) {
            return itemRowHtml({ item: x.item, amount: x.amount, total: x.total });
          }).join('') +
          reps.map(function (x) { return repayMonthRowHtml(x); }).join('') +
        '</div>' +
      '</section>';
    }

    if (!items.length) {
      monthHtml += '<div class="ff-plan-tip">目前只有每月还款（已自动计入各月合计与全年计划）。点「＋ 加一笔」可给某个月安排其它开销。</div>';
    } else if (!occ.length && fixed.length) {
      monthHtml += '<div class="ff-plan-tip">目前只有每月固定开销。像物业费、旅游、红包这类不是每月都有的，展开某个月点「＋ 加一笔」或点上方「新增预算项」单独安排。</div>';
    }

    var unplanned = [];
    for (var u = 1; u <= 12; u++) if (!monthMap[u].length && !(repByMonth[u] || []).length) unplanned.push(u);   // v57：已有还款行的月份不再提示「还没安排」
    var unpHtml = '';
    if (unplanned.length && occ.length) {
      unpHtml = '<div class="ff-plan-unp"><span>还没安排事项的月份：</span>' +
        unplanned.map(function (um) { return '<button type="button" data-addbitem="1" data-month="' + um + '">' + um + '月 ＋</button>'; }).join('') +
        '</div>';
    }

    var monthsWrap = monthHtml ? '<div class="ff-plan-months" id="ffPlanMonths">' + monthHtml + '</div>' : monthHtml;
    return '<section class="ff-card ff-plan-card" id="ffPlanList">' + html + monthsWrap + unpHtml + '</section>';
  }

  // 各月清单里的「还款」行（v62：预算页只读展示——还款是编制内容；标记已还只在总览/计划页做）
  function repayMonthRowHtml(x) {
    var meta = [];
    if (x.note) meta.push(esc(x.note));
    if (x.wantDay !== x.day) meta.push('小月按当月 ' + x.day + ' 日算');
    return '<div class="ff-rp-mrow' + (x.paid ? ' paid' : '') + '">' +
      '<div class="ff-rp-mday" aria-hidden="true"><b>' + x.day + '</b><small>日</small></div>' +
      '<div class="ff-rp-mmain">' +
        '<div class="ff-rp-mtitle"><b>' + esc(x.name) + '</b>' +
          '<span class="ff-chip ff-chip-mode">每月 ' + x.wantDay + ' 日还款</span>' +
          (x.paid ? '<span class="ff-chip ff-rp-paidchip">已还</span>' : '') + '</div>' +
        (meta.length ? '<div class="ff-rp-mmeta">' + meta.join(' · ') + '</div>' : '') +
      '</div>' +
      '<div class="ff-rp-mamt"><b>' + money(x.amount) + '</b></div>' +
      '<span class="ff-rp-mpay ff-rp-mstate' + (x.paid ? ' on' : '') + '">' + (x.paid ? '已还' : '未还') + '</span>' +
    '</div>';
  }

  function itemRowHtml(o) {
    var it = o.item;
    var chips = '<span class="ff-chip"><i class="ff-cat-dot" style="background:' + catColorOf(it.cat) + '"></i>' + esc(C.catName(d, 'expense', it.cat)) + '</span>' +
      '<span class="ff-chip ff-chip-mode">' + modeLabel(it) + '</span>';
    if (it.mode !== 'once') chips += '<span class="ff-chip ff-chip-ghost">' + esc(modeDetail(it)) + '</span>';
    return '<div class="ff-bpi" data-bitem="' + esc(it.id) + '">' +
      '<div class="ff-bpi-main">' +
        '<div class="ff-bpi-title"><b>' + esc(it.name) + '</b>' + chips + '</div>' +
        (it.note ? '<div class="ff-bpi-note">' + esc(it.note) + '</div>' : '') +
      '</div>' +
      '<div class="ff-bpi-amt">' +
        '<b>' + money(o.amount) + (o.fixedView ? '<small>/月</small>' : '') + '</b>' +
        (o.fixedView ? '<i>全年 ' + money(o.total) + ' · ' + esc(modeDetail(it)) + '</i>' : (it.mode === 'once' ? '<i>' + it.month + ' 月一次</i>' : '<i>全年 ' + money(o.total) + '</i>')) +
      '</div>' +
      '<div class="ff-bpi-act">' +
        '<button type="button" data-edititem="' + esc(it.id) + '" title="编辑预算项" aria-label="编辑预算项">' + ICO_EDIT + '</button>' +
        '<button type="button" class="del" data-delitem="' + esc(it.id) + '" title="删除预算项" aria-label="删除预算项">' + ICO_DEL + '</button>' +
      '</div>' +
    '</div>';
  }

  // 合并视图：两人各自盘子 + 月度对比 + 分类汇总
  function mergePlanHtml(plan) {
    if (!plan.items.length && !(plan.repayAnnual > 0)) {   // v57：仅有每月还款时也展示合并表（金额已计入）
      return '<section class="ff-card ff-bp-empty" id="ffPlanEmpty">' +
        '<div class="ff-bp-empty-ico" aria-hidden="true"><svg viewBox="0 0 48 48" width="42" height="42" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="10" width="36" height="32" rx="6"></rect><path d="M6 19h36M15 6v8M33 6v8"></path><path d="M24 26v10M19 31h10"></path></svg></div>' +
        '<h3>还没有合并数据</h3>' +
        '<p>先去切换上方的成员页签，各自把这一年预计要花的钱按事项列出来；<br />这里会自动合并成全家的年度盘子。</p>' +
        '<div class="ff-bp-empty-act">' + d.members.map(function (m) {
          return '<button class="ot-btn ghost" data-bmember="' + esc(m.id) + '">去给「' + esc(m.name) + '」做预算</button>';
        }).join('') + '</div>' +
      '</section>';
    }

    var splitCards = plan.byMember.map(function (p, i) {
      var share = plan.annual > 0 ? Math.round(p.annual / plan.annual * 1000) / 10 : 0;
      return '<div class="ff-msplit">' +
        '<div class="ff-msplit-h"><span><i class="ff-msplit-dot" style="background:' + memberColor(i) + '"></i>' + esc(p.name) + '</span><b>' + money(p.annual) + '</b></div>' +
        '<div class="ff-msplit-bar"><i style="width:' + Math.min(100, share) + '%;background:' + memberColor(i) + '"></i></div>' +
        '<div class="ff-msplit-f">占全家 ' + share + '% · ' + p.itemCount + ' 项' + (p.repayItemCount ? ' + 还款 ' + p.repayItemCount + ' 笔' : '') + ' · 月均 ' + money(C.num(p.annual) / 12) + '</div>' +
      '</div>';
    }).join('');

    var monthRows = '';
    for (var m = 1; m <= 12; m++) {
      var mv = plan.months[m - 1];
      var shareM = plan.annual > 0 ? Math.round(mv.total / plan.annual * 1000) / 10 : 0;
      monthRows += '<tr' + (mv.total > 0 ? '' : ' class="zero"') + '>' +
        '<th scope="row">' + m + ' 月</th>' +
        d.members.map(function (mem, mi) {
          var v = mv.byMember[mem.id] || 0;
          return '<td>' + (v > 0 ? money(v) : '—') + '</td>';
        }).join('') +
        '<td class="ff-mtot">' + (mv.total > 0 ? money(mv.total) : '—') + '</td>' +
        '<td class="ff-mshare"><div class="ff-mshare-bar"><i style="width:' + Math.min(100, shareM) + '%"></i></div><span>' + (mv.total > 0 ? shareM + '%' : '') + '</span></td>' +
      '</tr>';
    }
    var footRow = '<tr class="tt"><th scope="row">全年合计</th>' +
      plan.byMember.map(function (p) { return '<td>' + money(p.annual) + '</td>'; }).join('') +
      '<td class="ff-mtot">' + money(plan.annual) + '</td>' +
      '<td class="ff-mshare">100%</td></tr>';

    // 分类汇总
    var catMap = {};
    plan.items.forEach(function (it) {
      var pl = C.itemPlan(it);
      if (pl.total <= 0) return;
      if (!catMap[it.cat]) catMap[it.cat] = { id: it.cat, byMember: {}, total: 0 };
      catMap[it.cat].byMember[it.member] = C.num(catMap[it.cat].byMember[it.member] || 0) + pl.total;
      catMap[it.cat].byMember[it.member] = Math.round(catMap[it.cat].byMember[it.member] * 100) / 100;
      catMap[it.cat].total = Math.round((catMap[it.cat].total + pl.total) * 100) / 100;
    });
    // v57：还款并入分类汇总（固定为「还款」一行，与全年合计对得上）
    if (plan.repayAnnual > 0) {
      var rb = {};
      plan.byMember.forEach(function (p) { if (p.repayAnnual > 0) rb[p.id] = p.repayAnnual; });
      catMap[C.REPAY_ROW_ID] = { id: C.REPAY_ROW_ID, name: '还款', byMember: rb, total: plan.repayAnnual };
    }
    var catRows = Object.keys(catMap).map(function (k) { return catMap[k]; })
      .sort(function (a, b) { return b.total - a.total; })
      .map(function (c, ci) {
        var pct = plan.annual > 0 ? Math.round(c.total / plan.annual * 1000) / 10 : 0;
        return '<tr><th scope="row"><i class="ff-cat-dot" style="background:' + catColorOf(c.id) + '"></i>' + (c.id === C.REPAY_ROW_ID ? '还款' : esc(C.catName(d, 'expense', c.id))) + '</th>' +
          d.members.map(function (mem) { var v = c.byMember[mem.id] || 0; return '<td>' + (v > 0 ? money(v) : '—') + '</td>'; }).join('') +
          '<td class="ff-mtot">' + money(c.total) + '</td><td class="ff-mshare">' + pct + '%</td></tr>';
      }).join('');

    // v58：两张长表收进一个标签页卡片（默认「每月支出分布」，可切「按分类汇总」）
    var mtab = bUi.mergeTab === 'cat' ? 'cat' : 'month';
    var headMonths = '<thead><tr><th>月份</th>' + d.members.map(function (m) { return '<th>' + esc(m.name) + '</th>'; }).join('') + '<th>合计</th><th>占比</th></tr></thead>';
    var headCats = '<thead><tr><th>分类</th>' + d.members.map(function (m) { return '<th>' + esc(m.name) + '</th>'; }).join('') + '<th>合计</th><th>占比</th></tr></thead>';
    return '<section class="ff-card ff-merge-card" id="ffPlanMerge">' +
        '<div class="ff-plan-sec-h"><div class="ff-plan-sec-t"><b>两人的盘子</b><span>各自做的预算，合起来就是全家下一年大概要花的钱</span></div></div>' +
        '<div class="ff-msplits">' + splitCards + '</div>' +
      '</section>' +
      '<section class="ff-card ff-merge-tabs-card" id="ffMergeTables">' +
        '<div class="ff-mt-tabs" role="tablist" aria-label="合并明细">' +
          '<button type="button" class="ff-mt-tab' + (mtab === 'month' ? ' on' : '') + '" id="ffMtabMonth" role="tab" data-mtab="month" aria-selected="' + (mtab === 'month') + '" aria-controls="ffMergePaneMonth">每月支出分布</button>' +
          '<button type="button" class="ff-mt-tab' + (mtab === 'cat' ? ' on' : '') + '" id="ffMtabCat" role="tab" data-mtab="cat" aria-selected="' + (mtab === 'cat') + '" aria-controls="ffMergePaneCat">按分类汇总</button>' +
        '</div>' +
        '<div class="ff-mt-pane" id="ffMergePaneMonth" role="tabpanel" aria-labelledby="ffMtabMonth"' + (mtab === 'month' ? '' : ' hidden') + '>' +
          '<div class="ff-mt-pane-h"><b>每月支出分布</b><span>看哪几个月压力最大（含每月还款）</span></div>' +
          '<div class="ff-mt-wrap"><table class="ff-mt" id="ffMergeMonthTable">' + headMonths + '<tbody>' + monthRows + '</tbody><tfoot>' + footRow + '</tfoot></table></div>' +
        '</div>' +
        '<div class="ff-mt-pane" id="ffMergePaneCat" role="tabpanel" aria-labelledby="ffMtabCat"' + (mtab === 'cat' ? '' : ' hidden') + '>' +
          '<div class="ff-mt-pane-h"><b>按分类汇总</b><span>钱主要花在哪些方面（含「还款」一行）</span></div>' +
          '<div class="ff-mt-wrap"><table class="ff-mt ff-mt-cat" id="ffMergeCatTable">' + headCats + '<tbody>' + (catRows || '<tr><td colspan="5" class="ff-mt-empty">暂无数据</td></tr>') + '</tbody></table></div>' +
        '</div>' +
      '</section>' +
      '<div class="ff-hint ff-data-note ff-merge-note">切换上方成员页签可逐项修改某个人的预算；合并数据实时跟着变。每月还款已按成员计入每月合计与分类汇总。</div>';
  }

  function execInner(bp, label) {
    return '<div class="ff-card-h"><h3>执行情况 · ' + esc(label) + '</h3><span class="ff-mini">' + bp.year + ' 年 · 已花 ' + money(bp.used) +
      (bp.annual ? ' / 预算 ' + money(bp.annual) + '（' + bp.annualPct + '%）' : '') + '</span></div>' + budgetTable(bp) +
      (bp.repayAnnual > 0 ? '<div class="ff-hint ff-exec-note">每月还款已计入预算与已用：按「已还」标记统计，已还 ' + money(bp.repayPaid) + ' / 应还 ' + money(bp.repayAnnual) + '。</div>' : '');
  }

  function budgetTable(bp) {
    if (!bp.byCat.length) return '<div id="ffBudgetTable"><div class="ff-empty">还没有预算和支出数据。在上面添加预算项后，这里会按分类显示执行进度。</div></div>';
    return '<div class="ff-btable" id="ffBudgetTable">' + bp.byCat.map(function (x) {
      var over = x.budget > 0 && x.spent > x.budget;
      return '<div class="ff-bt-row"><span class="ff-bt-name">' + esc(x.name) + '</span>' +
        '<div class="ff-bar-track"><i class="' + (over ? 'over' : '') + '" style="width:' + (x.budget > 0 ? Math.min(100, x.pct) : 100) + '%"></i></div>' +
        '<span class="ff-bt-num">' + money(x.spent) + ' / ' + (x.budget > 0 ? money(x.budget) : '未设预算') + '</span>' +
        '<span class="ff-bt-pct ' + (over ? 'ff-down' : '') + '">' + (x.budget > 0 ? x.pct + '%' : '—') + '</span></div>';
    }).join('') + '</div>';
  }

  function findPlanItem(year, id) {
    var list = C.planItems(d, year);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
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
      bUi.months = {};
      renderBudget(host);
    };
    $('#ffMemberTabs').ondblclick = function (e) {
      var b = e.target.closest('[data-bmember]');
      if (b && b.getAttribute('data-bmember') !== 'all') openRenameMember(b.getAttribute('data-bmember'));
    };
    $('#ffBudgetYear').onchange = function () {
      d.budgets.year = +this.value; save(); renderBudget(host);
    };
    $('#ffAddItem').onclick = function () {
      openBudgetItem(null, { year: y, member: isAll ? d.members[0].id : mid, mode: 'once', month: new Date().getMonth() + 1 });
    };
    var cpBtn = $('#ffCopyPrev');
    if (cpBtn) cpBtn.onclick = function () {
      if (cpBtn.disabled) return;
      var target = isAll ? '两人' : C.memberName(d, mid);
      if (!confirm('沿用 ' + (y - 1) + ' 年的预算项到 ' + y + ' 年？\n会覆盖' + target + '在 ' + y + ' 年已做的预算。')) return;
      var n = 0;
      if (isAll) d.members.forEach(function (m) { n += C.copyPrevYear(d, y - 1, y, m.id); });
      else n = C.copyPrevYear(d, y - 1, y, mid);
      if (!n) { toast((y - 1) + ' 年没有可沿用的预算'); return; }
      save(); renderBudget(host); toast('已沿用 ' + (y - 1) + ' 年的 ' + n + ' 项预算');
    };
    var clrBtn = $('#ffClearYear');
    if (clrBtn) clrBtn.onclick = function () {
      var target = isAll ? '两人' : C.memberName(d, mid);
      if (!confirm('清空' + target + ' ' + y + ' 年的全部预算项？此操作不可撤销。')) return;
      var n = 0;
      if (isAll) d.members.forEach(function (m) { n += C.clearMemberYear(d, y, m.id); });
      else n = C.clearMemberYear(d, y, mid);
      save(); renderBudget(host); toast('已清空 ' + n + ' 项预算');
    };
    var main = $('#ffPlanRoot');
    main.addEventListener('click', function (e) {
      var goMem = e.target.closest('#ffPlanEmpty [data-bmember]');
      if (goMem) { budgetMember = goMem.getAttribute('data-bmember'); bUi.months = {}; renderBudget(host); return; }
      // v58：月份手风琴展开/收起（直接切 DOM，不重绘、不跳动）
      var pmt = e.target.closest('[data-pmtoggle]');
      if (pmt) {
        var pmo = +pmt.getAttribute('data-pmtoggle');
        var psec = document.getElementById('ffPm' + pmo);
        var plist = document.getElementById('ffPmPanel' + pmo);
        var popen = !(pmt.getAttribute('aria-expanded') === 'true');
        bUi.months[pmo] = popen;
        pmt.setAttribute('aria-expanded', popen ? 'true' : 'false');
        if (plist) plist.hidden = !popen;
        if (psec) psec.classList.toggle('open', popen);
        return;
      }
      // v58：合并视图标签页切换
      var mtabBtn = e.target.closest('[data-mtab]');
      if (mtabBtn) {
        var tab = mtabBtn.getAttribute('data-mtab') === 'cat' ? 'cat' : 'month';
        bUi.mergeTab = tab;
        $$('#ffMergeTables [data-mtab]').forEach(function (b) {
          var on = b.getAttribute('data-mtab') === tab;
          b.classList.toggle('on', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        $$('#ffMergeTables .ff-mt-pane').forEach(function (pane) {
          pane.hidden = pane.id !== (tab === 'cat' ? 'ffMergePaneCat' : 'ffMergePaneMonth');
        });
        return;
      }
      var ed = e.target.closest('[data-edititem]');
      if (ed) {
        var it = findPlanItem(y, ed.getAttribute('data-edititem'));
        if (it) openBudgetItem(it, { year: y });
        return;
      }
      var del = e.target.closest('[data-delitem]');
      if (del) {
        var dit = findPlanItem(y, del.getAttribute('data-delitem'));
        if (!dit) return;
        if (!confirm('删除预算项「' + dit.name + '」？')) return;
        C.delBudgetItem(d, y, dit.id); save(); renderBudget(host); toast('预算项已删除');
        return;
      }
      var add = e.target.closest('[data-addbitem]');
      if (add) {
        var monthAttr = add.getAttribute('data-month');
        openBudgetItem(null, {
          year: y,
          member: isAll ? d.members[0].id : mid,
          mode: add.getAttribute('data-mode') || 'once',
          month: monthAttr ? +monthAttr : undefined,
          cat: add.getAttribute('data-cat') || undefined
        });
        return;
      }
      var jump = e.target.closest('[data-jumpm]');
      if (jump && !isAll) {
        var mm = +jump.getAttribute('data-jumpm');
        var sec = document.getElementById('ffPm' + mm);
        if (sec) {
          // v58：先把该月手风琴展开再滚过去
          if (sec.querySelector('[data-pmtoggle]') && sec.querySelector('[data-pmtoggle]').getAttribute('aria-expanded') !== 'true') {
            bUi.months[mm] = true;
            renderBudget(host);
            sec = document.getElementById('ffPm' + mm);
          }
          if (sec) {
            sec.scrollIntoView({ behavior: 'smooth', block: 'center' });
            sec.classList.add('ff-flash');
            setTimeout(function () { sec.classList.remove('ff-flash'); }, 900);
          }
        } else {
          openBudgetItem(null, { year: y, member: mid, mode: 'once', month: mm });
        }
      }
    });
    main.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var jump = e.target.closest('[data-jumpm]');
      if (!jump || isAll) return;
      e.preventDefault();
      jump.click();
    });
  }

  // ================= 还款提醒（每月还款日 / 每月金额 / 已还标记） =================
  var ICO_BELL = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"></path><path d="M13.7 21a2 2 0 0 1-3.4 0"></path></svg>';

  function dueWhenText(nx) {
    if (nx.daysLeft === 0) return '今天还款';
    if (nx.daysLeft === 1) return '明天还款';
    if (nx.daysLeft > 1) return '还有 ' + nx.daysLeft + ' 天';
    return '已过还款日 ' + (-nx.daysLeft) + ' 天';
  }

  // ================= v62：计划页（还款计划 + 开销计划） =================
  function renderPlan(host) {
    var y = d.budgets.year || new Date().getFullYear();
    var items = C.planItems(d, y);
    // 开销计划 = 预算里编制的开销事项（不含还款），按月份摊开
    var months = [];
    for (var m = 0; m < 12; m++) months.push([]);
    items.forEach(function (it) {
      var pl = C.itemPlan(it);
      for (var k = 0; k < 12; k++) if (pl.months[k] > 0) months[k].push({ name: it.name, member: it.member, amount: pl.months[k], mode: it.mode });
    });
    var spendAnnual = 0, spendPeak = { m: 0, v: 0 };
    var spendMonths = months.map(function (list, idx) {
      var t = 0;
      list.forEach(function (x) { t += x.amount; });
      t = Math.round(t * 100) / 100;
      spendAnnual = Math.round((spendAnnual + t) * 100) / 100;
      if (t > spendPeak.v) spendPeak = { m: idx + 1, v: t };
      var rows = list.length
        ? list.map(function (x) {
            return '<span class="ff-sp-item"><b>' + esc(x.name) + '</b><i>' + money(x.amount) + '</i></span>';
          }).join('')
        : '<span class="ff-sp-none">本月没有开销安排</span>';
      return '<div class="ff-sp-month' + (t > 0 ? ' has' : '') + '" data-spm="' + (idx + 1) + '">' +
        '<div class="ff-sp-mh"><span class="ff-sp-no">' + (idx + 1) + ' 月</span><b>' + (t > 0 ? money(t) : '—') + '</b></div>' +
        '<div class="ff-sp-items">' + rows + '</div>' +
      '</div>';
    }).join('');

    var spendHtml = '<section class="ff-card" id="ffPlanSpendSec">' +
      '<div class="ff-card-h"><div><h3>' + y + ' 年开销计划 <span class="ff-rp-chip">' + items.length + ' 项</span></h3>' +
        '<p class="ff-bp-sub">预算里编制的开销事项（不含还款），按月份摊开看：哪个月要花多少、花在哪。</p></div>' +
        '<button type="button" class="ot-btn ghost ff-btn-sm" id="ffPlanGoBudget">去预算页编制 →</button></div>' +
      (items.length
        ? '<div class="ff-rp-stats">' +
            '<div class="ff-rp-stat"><span>全年开销</span><b>' + money(spendAnnual) + '</b><i>' + items.length + ' 项</i></div>' +
            '<div class="ff-rp-stat"><span>每月平均</span><b>' + money(Math.round(spendAnnual / 12 * 100) / 100) + '</b><i>全年 ÷ 12</i></div>' +
            '<div class="ff-rp-stat"><span>最高月份</span><b>' + (spendPeak.m ? spendPeak.m + ' 月' : '—') + '</b><i>' + (spendPeak.v ? money(spendPeak.v) : '还没有安排') + '</i></div>' +
          '</div>' +
          '<div class="ff-sp-months" id="ffPlanSpendList">' + spendMonths + '</div>'
        : '<div class="ff-rp-empty"><div class="ff-rp-empty-txt"><b>' + y + ' 年还没有开销计划</b><span>到「预算」页把这一年预计要花的钱按事项列出来（生活费、物业费、旅游……），这里就会按月份摊开显示。</span></div></div>') +
    '</section>';

    host.innerHTML = '<div id="ffPlanPage">' +
      '<div class="ff-plan-intro"><h3>' + y + ' 年计划</h3><p>还款计划 + 开销计划，两本账都在这一页；到期提醒在「总览」页，编制修改在「预算」页。</p></div>' +
      repayCardHtml(y) +
      spendHtml +
    '</div>';
    bindRepay();
    var gb = $('#ffPlanGoBudget');
    if (gb) gb.onclick = function () { showView('budget'); };
  }

  function repayCardHtml(y) {
    var rp = C.repaymentPlan(d, y);
    var head = '<div class="ff-card-h ff-rp-plan-h"><div><h3>' + y + ' 年还款计划 <span class="ff-rp-chip">' + rp.itemCount + ' 笔</span></h3>' +
      '<p class="ff-bp-sub">房贷、车贷、信用卡这些每月固定要还的钱：到期日、金额都在这；点某月到期项可标记已还。还款按年归属，换年份需到对应年度单独设置。</p></div>' +
      '<button type="button" class="ot-btn primary ff-btn-sm" id="ffAddRepay">＋ 添加还款</button></div>';
    if (!rp.itemCount) {
      return '<section class="ff-card ff-rp-plan-card" id="ffRepayCard">' + head +
        '<div class="ff-rp-empty">' +
          '<div class="ff-rp-empty-txt"><b>' + y + ' 年还没有还款计划</b><span>把房贷、车贷、信用卡这类每月固定要还的钱列进来：例如房贷每月 15 日还 ¥5,000。也可以在「预算」页新增预算项时选择「还款」类型。遇到小月没有 31 日时按当月最后一天算。</span></div>' +
          '<div class="ff-rp-empty-ex"><i>房贷 · 每月 15 日 · ¥5,000</i><i>车贷 · 每月 8 日 · ¥2,100</i><i>信用卡 · 每月 20 日 · ¥1,500</i></div>' +
        '</div>' +
      '</section>';
    }
    return '<section class="ff-card ff-rp-plan-card" id="ffRepayCard">' + head +
      '<div class="ff-rp-stats">' +
        '<div class="ff-rp-stat"><span>全年应还</span><b>' + money(rp.annual) + '</b><i>' + rp.count + ' 期 · 月均 ' + money(rp.avgMonth) + '</i></div>' +
        '<div class="ff-rp-stat ok"><span>已还</span><b>' + money(rp.paidAnnual) + '</b><i>' + rp.paidCount + ' 期</i></div>' +
        '<div class="ff-rp-stat"><span>待还</span><b>' + money(rp.unpaidAnnual) + '</b><i>' + rp.unpaidCount + ' 期</i></div>' +
      '</div>' +
      '<div class="ff-plan-sec-h"><div class="ff-plan-sec-t"><b>还款项</b><span>每月还款日与金额</span></div></div>' +
      '<div class="ff-rp-list" id="ffRepayList">' + rp.items.map(function (it) { return repayItemRowHtml(it, y); }).join('') + '</div>' +
      '<div class="ff-plan-sec-h"><div class="ff-plan-sec-t"><b>各月到期安排</b><span>' + y + ' 年 · 点某笔到期金额可标记已还</span></div></div>' +
      '<div class="ff-rp-grid" id="ffRepayGrid">' + repayGridHtml(rp, y) + '</div>' +
    '</section>';
  }

  function repayItemRowHtml(it, y) {
    var chips = '<span class="ff-chip">' + esc(C.memberName(d, it.member)) + '</span>';
    if (it.account) chips += '<span class="ff-chip">' + esc(C.accountName(d, it.account)) + '</span>';
    chips += '<span class="ff-chip ff-chip-mode">每月 ' + it.day + ' 日</span>';
    var meta = [];
    if (it.note) meta.push(esc(it.note));
    meta.push((it.mode === 'custom' ? '各月不同 · ' : '') + it.count + ' 期');
    if (it.paidMonths) meta.push('已还 ' + it.paidMonths + ' 期');
    // v60：各月不同的还款直接在行内铺开 12 个月金额，金额与月份一一对应（几月还多少一眼看清）
    var thisM = (y === new Date().getFullYear()) ? new Date().getMonth() + 1 : 0;
    var mbar = '';
    if (it.mode === 'custom') {
      var cells = '';
      for (var m = 1; m <= 12; m++) {
        var v = it.months && it.months[m - 1] ? it.months[m - 1] : 0;
        cells += '<span class="ff-rp-mb' + (v > 0 ? ' has' : '') + (m === thisM ? ' cur' : '') + '"' +
          (v > 0 ? ' title="' + m + ' 月 ' + money(v) + '"' : '') + '><em>' + m + '</em><b>' + (v > 0 ? shortMoney(v) : '—') + '</b></span>';
      }
      mbar = '<div class="ff-rp-mbar" aria-label="各月还款金额">' + cells + '</div>';
    }
    var amt = it.mode === 'custom'
      ? '<b>各月不同</b><i>全年 ' + money(it.total) + '</i>'
      : '<b>' + money(it.amount) + '<small>/月</small></b><i>全年 ' + money(it.total) + '</i>';
    return '<div class="ff-rp-item' + (it.mode === 'custom' ? ' ff-rp-multi' : '') + '" data-repitem="' + esc(it.id) + '">' +
      '<div class="ff-rp-daybadge" aria-hidden="true"><b>' + it.day + '</b><small>日</small></div>' +
      '<div class="ff-rp-main">' +
        '<div class="ff-rp-title"><b>' + esc(it.name) + '</b>' + chips + '</div>' +
        '<div class="ff-rp-meta">' + meta.join(' · ') + '</div>' +
        mbar +
      '</div>' +
      '<div class="ff-rp-amt">' + amt + '</div>' +
      '<div class="ff-bpi-act">' +
        '<button type="button" data-editrep="' + esc(it.id) + '" title="编辑还款" aria-label="编辑还款：' + esc(it.name) + '">' + ICO_EDIT + '</button>' +
        '<button type="button" class="del" data-delrep="' + esc(it.id) + '" title="删除还款" aria-label="删除还款：' + esc(it.name) + '">' + ICO_DEL + '</button>' +
      '</div>' +
    '</div>';
  }

  function repayGridHtml(rp, y) {
    var now = new Date(), curY = now.getFullYear(), curM = now.getMonth() + 1;
    return rp.months.map(function (mo) {
      var has = mo.count > 0, isCur = y === curY && mo.m === curM;
      var cls = 'ff-rp-cell' + (has ? '' : ' zero') + (isCur ? ' cur' : '') + (has && mo.paidCount === mo.count ? ' done' : '');
      var items = mo.items.map(function (x) {
        var tip = (+x.date.slice(5, 7)) + ' 月 ' + x.day + ' 日 · ' + x.name + ' · ' + money(x.amount) + (x.paid ? '（已还，点击取消）' : '（点击标记已还）');
        return '<button type="button" class="ff-rp-due' + (x.paid ? ' paid' : '') + '" data-rptoggle="' + esc(x.repId) + '" data-rpym="' + esc(x.ym) + '" title="' + esc(tip) + '" aria-label="' + esc(tip) + '" aria-pressed="' + (x.paid ? 'true' : 'false') + '">' +
          '<i class="ff-rp-mark" aria-hidden="true">' + (x.paid ? '✓' : '') + '</i>' +
          '<span class="ff-rp-due-t"><em>' + x.day + '日</em>' + esc(x.name) + '</span>' +
          '<b>' + money(x.amount) + '</b>' +
        '</button>';
      }).join('');
      return '<div class="' + cls + '" data-rpm="' + mo.m + '">' +
        '<div class="ff-rp-cell-h"><span>' + mo.m + ' 月' + (isCur ? ' · 本月' : '') + '</span>' + (has ? '<b>' + money(mo.total) + '</b>' : '<b>—</b>') + '</div>' +
        '<div class="ff-rp-cell-l">' + (items || '<span class="ff-rp-none">无还款</span>') + '</div>' +
      '</div>';
    }).join('');
  }

  function toggleRepayPaid(id, ym) {
    var on = C.toggleRepaid(d, id, ym);
    if (on === null || on === undefined) return;
    save();
    var sy = window.pageYOffset || document.documentElement.scrollTop || 0;   // v58：标记已还后不跳回顶部
    showView(view);
    window.scrollTo(0, sy);
    toast(on ? '已标记为已还' : '已取消已还标记');
  }

  function bindRepay() {
    // v62：预算页（每月固定清单里的还款项）与计划页（还款计划）共用这套还款交互
    var wrap = $('#ffPlanRoot') || $('#ffPlanPage');
    if (!wrap) return;
    wrap.addEventListener('click', function (e) {
      if (e.target.closest('#ffAddRepay')) {
        // v59：新增还款归属当前预算年
        openRepayItem(null, { member: budgetMember !== 'all' ? budgetMember : '', year: d.budgets.year || new Date().getFullYear() });
        return;
      }
      var rt = e.target.closest('[data-rtoggle]');
      if (rt) {
        var more = document.getElementById('ffRepayMore');
        var ropen = !(rt.getAttribute('aria-expanded') === 'true');
        bUi.repayOpen = ropen;
        rt.setAttribute('aria-expanded', ropen ? 'true' : 'false');
        if (more) more.hidden = !ropen;
        return;
      }
      var tg = e.target.closest('[data-rptoggle]');
      if (tg) { toggleRepayPaid(tg.getAttribute('data-rptoggle'), tg.getAttribute('data-rpym')); return; }
      var ed = e.target.closest('[data-editrep]');
      if (ed) {
        var r = C.repaymentList(d, d.budgets.year).filter(function (x) { return x.id === ed.getAttribute('data-editrep'); })[0];
        if (r) openRepayItem(r, {});
        return;
      }
      var del = e.target.closest('[data-delrep]');
      if (del) {
        var rd = C.repaymentList(d, d.budgets.year).filter(function (x) { return x.id === del.getAttribute('data-delrep'); })[0];
        if (!rd) return;
        if (!confirm('删除还款「' + rd.name + '」？该还款的已还记录也会一并清除。')) return;
        C.delRepayment(d, rd.id); save(); showView(view); toast('还款已删除');
      }
    });
  }

  // 添加 / 编辑还款提醒弹窗
  function openRepayItem(rep, op) {
    op = op || {};
    var editId = rep ? rep.id : null;
    var S = rep ? JSON.parse(JSON.stringify(rep)) : {
      year: op.year || d.budgets.year || new Date().getFullYear(),
      name: '', day: 1, mode: 'fixed', amount: 0, amounts: {}, paid: {},
      member: (op.member && op.member !== 'all') ? op.member : d.members[0].id,
      account: '', note: ''
    };
    S.year = S.year || d.budgets.year || new Date().getFullYear();   // v59：还款归属年份
    S.amounts = S.amounts || {};
    S.day = +S.day || 1;
    S.amount = C.num(S.amount);
    S.mode = S.mode === 'custom' ? 'custom' : 'fixed';
    S.member = S.member || d.members[0].id;
    S.account = S.account || '';
    S.note = S.note || '';
    S.name = S.name || '';

    function dayOptions() {
      var out = '';
      for (var i = 1; i <= 31; i++) out += '<option value="' + i + '"' + (i === S.day ? ' selected' : '') + '>' + i + ' 日</option>';
      return out;
    }
    function amtHtml() {
      if (S.mode === 'custom') {
        var cells = '';
        for (var k = 1; k <= 12; k++) {
          cells += '<label class="ff-cg-cell"><em>' + k + '月</em><input class="ff-input" type="number" min="0" step="0.01" inputmode="decimal" data-rm="' + k + '" value="' + (S.amounts[String(k)] ? S.amounts[String(k)] : '') + '" placeholder="—" /></label>';
        }
        return '<div class="ff-field"><span>各月还款金额（元，留空表示当月不还）</span><div class="ff-custom-grid" id="ffRepCustom">' + cells + '</div></div>';
      }
      return '<label class="ff-field"><span>每月还款金额（元）</span><input id="ffRepAmt" class="ff-input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="如：5200" value="' + (S.amount ? S.amount : '') + '" /></label>';
    }

    var mask = $('#ffMask');
    mask.innerHTML =
      '<div class="ff-modal ff-repay-modal" id="ffRepayModal" role="dialog" aria-modal="true" aria-label="' + (editId ? '编辑还款提醒' : '添加还款提醒') + '">' +
        '<div class="ff-modal-h"><h3>' + (editId ? '编辑还款' : '添加还款') + '</h3><button id="ffRepClose" type="button" aria-label="关闭">×</button></div>' +
        '<div class="ff-bim-body">' +
          (editId ? '' : '<div class="ff-kind-switch" role="tablist" aria-label="新增哪一种"><button type="button" class="ff-kind-tab" role="tab" aria-selected="false" data-rkind="expense">开销预算</button><button type="button" class="ff-kind-tab on" role="tab" aria-selected="true" data-rkind="repay">还款（房贷 / 车贷 / 信用卡）</button></div>') +
          '<div class="ff-hint ff-rep-year-note">本笔还款归属 <b>' + S.year + ' 年</b>，只计入该年预算；换年份请到对应年度重新添加。</div>' +
          '<div class="ff-bim-row2">' +
            '<label class="ff-field"><span>还款名称</span><input id="ffRepName" class="ff-input" maxlength="20" value="' + esc(S.name) + '" placeholder="如：房贷 / 车贷 / 信用卡" /></label>' +
            '<label class="ff-field"><span>每月还款日</span><select id="ffRepDay" class="ff-input">' + dayOptions() + '</select></label>' +
          '</div>' +
          '<div class="ff-hint">每月这一天还款；遇到小月没有 31 日时按当月最后一天（如 2 月按 28/29 日）算。</div>' +
          '<div class="ff-field"><span>还款金额方式</span><div class="ff-mode-tabs ff-repay-modes" id="ffRepModes">' +
            '<button type="button" class="ff-mode-tab' + (S.mode === 'fixed' ? ' on' : '') + '" data-rmode="fixed">每月固定</button>' +
            '<button type="button" class="ff-mode-tab' + (S.mode === 'custom' ? ' on' : '') + '" data-rmode="custom">各月不同</button>' +
          '</div></div>' +
          '<div id="ffRepAmtWrap">' + amtHtml() + '</div>' +
          '<div class="ff-bim-row2">' +
            '<label class="ff-field"><span>谁还</span><select id="ffRepMember" class="ff-input">' + d.members.map(function (m) { return '<option value="' + esc(m.id) + '"' + (m.id === S.member ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('') + '</select></label>' +
            '<label class="ff-field"><span>扣款账户（选填）</span><select id="ffRepAccount" class="ff-input"><option value="">不指定</option>' + d.accounts.map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === S.account ? ' selected' : '') + '>' + esc(a.name) + '</option>'; }).join('') + '</select></label>' +
          '</div>' +
          '<label class="ff-field"><span>备注（选填）</span><input id="ffRepNote" class="ff-input" maxlength="40" value="' + esc(S.note) + '" placeholder="如：自动扣款 / 公积金对冲" /></label>' +
          '<div class="ff-bim-preview" id="ffRepPreview"></div>' +
        '</div>' +
        '<div class="ff-modal-foot">' +
          (editId ? '<button class="ot-btn danger ff-rp-delbtn" id="ffRepDel" type="button">删除</button>' : '') +
          '<button class="ot-btn ghost" id="ffRepCancel" type="button">取消</button><button class="ot-btn primary" id="ffRepSave" type="button">保存还款</button>' +
        '</div>' +
      '</div>';
    mask.hidden = false;
    var modal = $('#ffRepayModal');

    function sync() {
      var el;
      el = $('#ffRepName'); if (el) S.name = el.value;
      el = $('#ffRepDay'); if (el) S.day = +el.value || 1;
      el = $('#ffRepAmt'); if (el) S.amount = C.num(el.value);
      var cg = $('#ffRepCustom');
      if (cg) {
        var am = {};
        $$('#ffRepCustom [data-rm]').forEach(function (inp) {
          var v = C.num(inp.value);
          if (v > 0) am[inp.getAttribute('data-rm')] = v;
        });
        S.amounts = am;
      }
      el = $('#ffRepMember'); if (el) S.member = el.value;
      el = $('#ffRepAccount'); if (el) S.account = el.value;
      el = $('#ffRepNote'); if (el) S.note = el.value;
    }

    function updatePreview() {
      var box = $('#ffRepPreview');
      if (!box) return;
      var total = 0, cnt = 0;
      if (S.mode === 'custom') {
        Object.keys(S.amounts || {}).forEach(function (k) { var v = C.num(S.amounts[k]); if (v > 0) { total += v; cnt++; } });
      } else if (C.num(S.amount) > 0) {
        total = C.num(S.amount) * 12; cnt = 12;
      }
      total = Math.round(total * 100) / 100;
      if (total > 0) {
        box.innerHTML = '<span>每月 ' + S.day + ' 日还款</span><b>' + money(total) + '</b><span>· 全年 ' + cnt + ' 期' +
          (S.mode === 'custom' ? ' · 各月金额不同' : ' · 每月 ' + money(C.num(S.amount))) + '</span>';
      } else {
        box.innerHTML = '<span>填好还款日和金额后，这里显示每月还款与全年合计</span>';
      }
    }

    function renderAmt() {
      $('#ffRepAmtWrap').innerHTML = amtHtml();
      $$('#ffRepModes .ff-mode-tab').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-rmode') === S.mode); });
    }

    function submit() {
      sync();
      var nm = (S.name || '').trim();
      if (!nm) { toast('请填写还款名称'); var ni = $('#ffRepName'); if (ni) ni.focus(); return; }
      if (S.mode === 'custom') {
        if (!Object.keys(S.amounts || {}).length) { toast('至少填一个月的还款金额'); return; }
      } else if (C.num(S.amount) <= 0) {
        toast('请填写每月还款金额'); var ai = $('#ffRepAmt'); if (ai) ai.focus(); return;
      }
      var payload = {
        year: S.year, name: nm, day: S.day, mode: S.mode, amount: C.num(S.amount), amounts: S.amounts,
        member: S.member, account: S.account, note: (S.note || '').trim()
      };
      if (editId) C.updateRepayment(d, editId, payload);
      else C.addRepayment(d, payload);
      save(); closeModal(); showView(view);
      toast(editId ? '还款已保存' : '还款已添加');
    }

    $('#ffRepClose').onclick = closeModal;
    $('#ffRepCancel').onclick = closeModal;
    $('#ffRepSave').onclick = submit;
    var delBtn = $('#ffRepDel');
    if (delBtn) delBtn.onclick = function () {
      if (!confirm('删除还款「' + S.name + '」？该还款的已还记录也会一并清除。')) return;
      C.delRepayment(d, editId); save(); closeModal(); showView(view); toast('还款已删除');
    };
    modal.addEventListener('click', function (e) {
      // v62：新增还款时也能切回「开销预算」
      var ke = e.target.closest('[data-rkind="expense"]');
      if (ke) { sync(); openBudgetItem(null, { year: S.year, member: S.member, mode: 'once', month: new Date().getMonth() + 1 }); return; }
      var mb = e.target.closest('[data-rmode]');
      if (mb) {
        var nm = mb.getAttribute('data-rmode');
        if (nm === S.mode) return;
        sync(); S.mode = nm; renderAmt(); updatePreview();
      }
    });
    modal.addEventListener('input', function () { sync(); updatePreview(); });
    modal.addEventListener('change', function () { sync(); updatePreview(); });
    modal.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); submit(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
    });
    updatePreview();
    setTimeout(function () { var el = $('#ffRepName'); if (el) el.focus(); }, 50);
  }

  // ================= 预算项编辑弹窗 =================
  function monthOptions(cur) {
    var out = '';
    for (var m = 1; m <= 12; m++) out += '<option value="' + m + '"' + (m === cur ? ' selected' : '') + '>' + m + ' 月</option>';
    return out;
  }

  function openBudgetItem(item, op) {
    op = op || {};
    var y = op.year || d.budgets.year || new Date().getFullYear();
    var editId = item ? item.id : null;
    var S = item ? JSON.parse(JSON.stringify(item)) : {
      member: op.member || (budgetMember && budgetMember !== 'all' ? budgetMember : d.members[0].id),
      cat: op.cat || (C.allCats(d, 'expense')[0] ? C.allCats(d, 'expense')[0].id : 'food'),
      name: '', mode: op.mode || 'once', amount: 0,
      month: op.month || (new Date().getMonth() + 1), from: 1, to: 12,
      months: (op.mode === 'multi' && op.month) ? [op.month] : [], amounts: {}, note: ''
    };
    S.amounts = S.amounts || {};
    S.months = S.months || [];
    S.mode = S.mode || 'once';
    S.month = +S.month || (new Date().getMonth() + 1);
    S.from = +S.from || 1; S.to = +S.to || 12;
    S.amount = C.num(S.amount);
    S.note = S.note || '';
    if (!S.name) S.name = '';

    var MODE_DESC = {
      once: '只在某一个月花一次：物业费、旅游、春节红包、买家电…',
      monthly: '每个月都会发生的固定开销：房租/房贷、生活费、话费、兴趣班…',
      multi: '同一种开销在几个指定月份各花一次：季度费、物业费分季交、人情往来…',
      custom: '12 个月金额各不一样、或者只有个别月有：按月份分别填多少。'
    };
    var MODE_TABS = [['once', '单次某月'], ['monthly', '每月固定'], ['multi', '多个月份'], ['custom', '按月自填']];

    function catButtonsHtml() {
      return C.allCats(d, 'expense').map(function (c, i) {
        return '<button type="button" class="ff-cat' + (c.id === S.cat ? ' on' : '') + '" data-bicat="' + esc(c.id) + '">' +
          '<i style="background:' + catVar('expense', c.id, i) + '"></i>' + esc(c.name) + '</button>';
      }).join('');
    }
    function modeTabsHtml() {
      return MODE_TABS.map(function (x) {
        return '<button type="button" class="ff-mode-tab' + (x[0] === S.mode ? ' on' : '') + '" data-bimode="' + x[0] + '">' + x[1] + '</button>';
      }).join('');
    }
    function whenHtml() {
      if (S.mode === 'once') {
        return '<div class="ff-bim-row2">' +
          '<label class="ff-field"><span>发生在哪个月</span><select id="ffItemMonth" class="ff-input">' + monthOptions(S.month) + '</select></label>' +
          '<label class="ff-field"><span>金额（元）</span><input id="ffItemAmount" class="ff-input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="如：2400" value="' + (S.amount ? S.amount : '') + '" /></label>' +
        '</div>';
      }
      if (S.mode === 'monthly') {
        return '<div class="ff-bim-row2">' +
          '<label class="ff-field"><span>从哪个月开始</span><select id="ffItemFrom" class="ff-input">' + monthOptions(S.from) + '</select></label>' +
          '<label class="ff-field"><span>到哪个月结束</span><select id="ffItemTo" class="ff-input">' + monthOptions(S.to) + '</select></label>' +
        '</div>' +
        '<label class="ff-field"><span>每月金额（元）</span><input id="ffItemAmount" class="ff-input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="如：2000" value="' + (S.amount ? S.amount : '') + '" /></label>';
      }
      if (S.mode === 'multi') {
        var picks = '';
        for (var m = 1; m <= 12; m++) {
          picks += '<button type="button" class="ff-mpick' + (S.months.indexOf(m) >= 0 ? ' on' : '') + '" data-bimonth="' + m + '">' + m + '月</button>';
        }
        return '<div class="ff-field"><span>发生在哪些月份（可多选）</span><div class="ff-month-pick" id="ffItemMonths">' + picks + '</div></div>' +
          '<label class="ff-field"><span>每次金额（元）</span><input id="ffItemAmount" class="ff-input" type="number" min="0" step="0.01" inputmode="decimal" placeholder="如：5000" value="' + (S.amount ? S.amount : '') + '" /></label>';
      }
      var cells = '';
      for (var k = 1; k <= 12; k++) {
        cells += '<label class="ff-cg-cell"><em>' + k + '月</em><input class="ff-input" type="number" min="0" step="0.01" inputmode="decimal" data-cm="' + k + '" value="' + (S.amounts[String(k)] ? S.amounts[String(k)] : '') + '" placeholder="—" /></label>';
      }
      return '<div class="ff-field"><span>各月金额（元，留空表示这个月不安排）</span><div class="ff-custom-grid" id="ffItemCustom">' + cells + '</div></div>';
    }

    var mask = $('#ffMask');
    mask.innerHTML =
      '<div class="ff-modal ff-bitem-modal" id="ffItemModal" role="dialog" aria-modal="true" aria-label="' + (editId ? '编辑预算项' : '新增预算项') + '">' +
        '<div class="ff-modal-h"><h3>' + (editId ? '编辑预算项' : '新增预算项') + '</h3><button id="ffItemClose" type="button" aria-label="关闭">×</button></div>' +
        '<div class="ff-bim-body">' +
          (editId ? '' : '<div class="ff-kind-switch" role="tablist" aria-label="新增哪一种"><button type="button" class="ff-kind-tab on" role="tab" aria-selected="true" data-bikind="expense">开销预算</button><button type="button" class="ff-kind-tab" role="tab" aria-selected="false" data-bikind="repay">还款（房贷 / 车贷 / 信用卡）</button></div>') +
          '<div class="ff-bim-row2">' +
            '<label class="ff-field"><span>成员</span><select id="ffItemMember" class="ff-input">' + d.members.map(function (m) {
              return '<option value="' + esc(m.id) + '"' + (m.id === S.member ? ' selected' : '') + '>' + esc(m.name) + '</option>';
            }).join('') + '</select></label>' +
            '<label class="ff-field"><span>事项名称</span><input id="ffItemName" class="ff-input" maxlength="24" value="' + esc(S.name) + '" placeholder="如：物业费 / 春节红包 / 旅游" /></label>' +
          '</div>' +
          '<div class="ff-field"><span>分类</span><div class="ff-cat-grid ff-bim-cats" id="ffItemCats">' + catButtonsHtml() + '</div></div>' +
          '<div class="ff-field"><span>发生方式</span><div class="ff-mode-tabs" id="ffItemModes">' + modeTabsHtml() + '</div>' +
            '<div class="ff-hint" id="ffModeHint">' + MODE_DESC[S.mode] + '</div></div>' +
          '<div id="ffItemWhen">' + whenHtml() + '</div>' +
          '<label class="ff-field"><span>备注（选填）</span><input id="ffItemNote" class="ff-input" maxlength="60" value="' + esc(S.note) + '" placeholder="如：一年一次 / 和对象一起去 / 给爸妈的" /></label>' +
          '<div class="ff-bim-preview" id="ffItemPreview"></div>' +
        '</div>' +
        '<div class="ff-modal-foot"><button class="ot-btn ghost" id="ffItemCancel" type="button">取消</button><button class="ot-btn primary" id="ffItemSave" type="button">保存预算项</button></div>' +
      '</div>';
    mask.hidden = false;
    var modal = $('#ffItemModal');

    function sync() {
      var el;
      el = $('#ffItemMember'); if (el) S.member = el.value;
      el = $('#ffItemName'); if (el) S.name = el.value;
      el = $('#ffItemCats .ff-cat.on'); if (el) S.cat = el.getAttribute('data-bicat');
      el = $('#ffItemAmount'); if (el) S.amount = C.num(el.value);
      el = $('#ffItemMonth'); if (el) S.month = +el.value || 1;
      el = $('#ffItemFrom'); if (el) S.from = +el.value || 1;
      el = $('#ffItemTo'); if (el) S.to = +el.value || 12;
      var mmWrap = $('#ffItemMonths');
      if (mmWrap) S.months = $$('#ffItemMonths .ff-mpick.on').map(function (b) { return +b.getAttribute('data-bimonth'); });
      var cg = $('#ffItemCustom');
      if (cg) {
        var am = {};
        $$('#ffItemCustom [data-cm]').forEach(function (inp) {
          var v = C.num(inp.value);
          if (v > 0) am[inp.getAttribute('data-cm')] = v;
        });
        S.amounts = am;
      }
      el = $('#ffItemNote'); if (el) S.note = el.value;
    }

    function updatePreview() {
      var box = $('#ffItemPreview');
      if (!box) return;
      var pl = C.itemPlan(S);
      if (pl.total > 0) {
        var extra = S.mode === 'once' ? (S.month + ' 月一次性') :
          S.mode === 'monthly' ? (S.from + '-' + S.to + ' 月 · 每月 ' + money(C.num(S.amount))) :
          ('共 ' + pl.count + ' 个月有安排');
        box.innerHTML = '<span>这一项全年合计</span><b>' + money(pl.total) + '</b><span>· ' + esc(extra) + '</span>';
      } else {
        box.innerHTML = '<span>填好金额与月份后，这里显示这一项的全年合计</span>';
      }
    }

    function renderWhen() {
      $('#ffItemWhen').innerHTML = whenHtml();
      $$('#ffItemModes .ff-mode-tab').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-bimode') === S.mode); });
      $('#ffModeHint').textContent = MODE_DESC[S.mode];
    }

    function submit() {
      sync();
      var amt = C.num(S.amount);
      if (S.mode === 'custom') {
        if (!Object.keys(S.amounts || {}).length) { toast('至少填一个月的金额'); return; }
      } else if (amt <= 0) {
        toast('请填写金额'); var ai = $('#ffItemAmount'); if (ai) ai.focus(); return;
      }
      if (S.mode === 'multi' && !S.months.length) { toast('请选择至少一个月份'); return; }
      var payload = {
        member: S.member, cat: S.cat,
        name: (S.name || '').trim() || C.catName(d, 'expense', S.cat),
        mode: S.mode, amount: amt, month: S.month, from: S.from, to: S.to,
        months: S.months, amounts: S.amounts, note: (S.note || '').trim()
      };
      if (editId) C.updateBudgetItem(d, y, editId, payload);
      else C.addBudgetItem(d, y, payload);
      save(); closeModal(); showView('budget');
      toast(editId ? '预算项已保存' : '预算项已添加');
    }

    $('#ffItemClose').onclick = closeModal;
    $('#ffItemCancel').onclick = closeModal;
    $('#ffItemSave').onclick = submit;
    $('#ffItemMember').onchange = function () { sync(); };
    $('#ffItemCats').onclick = function (e) {
      var b = e.target.closest('[data-bicat]');
      if (!b) return;
      sync(); S.cat = b.getAttribute('data-bicat');
      $('#ffItemCats').innerHTML = catButtonsHtml();
      updatePreview();
    };
    modal.addEventListener('click', function (e) {
      // v62：新增预算项时可选择「是不是还款」——选还款切到还款表单（归属同一预算年）
      var kb = e.target.closest('[data-bikind]');
      if (kb && kb.getAttribute('data-bikind') === 'repay') {
        sync();
        openRepayItem(null, { member: S.member, year: y });
        return;
      }
      var mb = e.target.closest('[data-bimode]');
      if (mb) {
        var nm = mb.getAttribute('data-bimode');
        if (nm === S.mode) return;
        sync(); S.mode = nm; renderWhen(); updatePreview();
        return;
      }
      var mp = e.target.closest('.ff-mpick');
      if (mp) {
        sync();
        var m = +mp.getAttribute('data-bimonth');
        var idx = S.months.indexOf(m);
        if (idx >= 0) S.months.splice(idx, 1); else S.months.push(m);
        S.months.sort(function (a, b) { return a - b; });
        mp.classList.toggle('on', S.months.indexOf(m) >= 0);
        updatePreview();
      }
    }, false);
    modal.addEventListener('input', function () { sync(); updatePreview(); });
    modal.addEventListener('change', function () { sync(); updatePreview(); });
    modal.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); submit(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeModal(); }
    });
    updatePreview();
    setTimeout(function () { var el = $('#ffItemName'); if (el) el.focus(); }, 50);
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
    var cloudReady = !!(window.TQCloud && window.TQCloud.enabled && window.TQCloud.enabled());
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
      '<section class="ff-card" id="ffDataCard"><div class="ff-card-h"><h3>数据管理</h3>' +
        '<span class="ff-mini ' + (cloudReady ? 'ff-cloud-on' : '') + '" id="ffCloudState">' + (cloudReady ? '云端同步：已开启' : '云端同步：本机模式') + '</span></div>' +
        '<div class="ff-data-actions"><button class="ot-btn ghost" id="ffExport">导出 CSV</button>' +
          '<label class="ot-btn ghost ff-import-label">导入 CSV<input type="file" id="ffImport" accept=".csv,text/csv" hidden /></label>' +
          '<button class="ot-btn danger" id="ffClearData">清空全部数据</button></div>' +
        '<div class="ff-hint ff-data-note" id="ffCloudNote">' + (cloudReady
          ? '已开启云端同步：预算与记账改动会自动上传云端，换电脑或换浏览器用同一云端链接打开会自动恢复；本机也保留一份，并随「网站备份」一起打包。'
          : '当前保存在本机浏览器；用云端链接打开时会自动同步到云端，换电脑即可恢复。也可随「网站备份」一起打包。') +
        '导出的 CSV 可用 Excel 打开。</div>' +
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
      openBudgetItem: openBudgetItem,
      openRepayItem: openRepayItem,
      budgetMember: function () { return budgetMember; }
    }
  };
})();
