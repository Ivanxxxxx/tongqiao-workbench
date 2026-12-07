/* 统侨科工作台 · 加班统计原生模块 v10
 * 从独立 iframe 融合为工作台原生视图：共用主题令牌 / 云同步 / 手机适配 / 提示条。
 * 保留完整业务功能：录入、编辑、删除、时长自动换算、月度汇总、统侨模板 Excel 导入导出、清空。
 * 去掉重复：独立登录/身份条/独立标题/独立 toast/独立配色（全部用工作台的）。
 * 数据 key 仍为 tq_entries_徐梦华，与旧 iframe 版本完全兼容。
 */
(function () {
  'use strict';
  // Excel 大库改为按需加载：进入工具只加载本文件，点导出/导入才拉库，首屏秒开
  var LIB = { loaded: false, loading: null };
  function loadExcelLibs() {
    if (LIB.loaded) return Promise.resolve();
    if (LIB.loading) return LIB.loading;
    function one(src) {
      return new Promise(function (res, rej) {
        var s = document.createElement('script');
        s.src = src + (src.indexOf('?') >= 0 ? '&' : '?') + 'v=17';
        s.onload = res; s.onerror = function () { rej(new Error('加载失败：' + src)); };
        document.head.appendChild(s);
      });
    }
    LIB.loading = one('vendor/overtime/template.js')
      .then(function () { return one('vendor/overtime/exceljs.min.js'); })
      .then(function () { return one('vendor/overtime/xlsx.full.min.js'); })
      .then(function () { return one('vendor/overtime/xlsx.js'); })
      .then(function () { LIB.loaded = true; })
      .catch(function (e) { LIB.loading = null; throw e; });
    return LIB.loading;
  }
  var USER = { name: '徐梦华', dept: '统侨科' };
  var KEY = 'tq_entries_' + encodeURIComponent(USER.name);
  var SET_KEY = 'tq_settings_' + encodeURIComponent(USER.name);
  var LS_CURRENT = 'tq_current_user';
  var TYPE_LABEL = { weekday: '工作日', weekend: '双休日', holiday: '法定节假日' };
  var RATES = { weekday: 15, weekend: 20, holiday: 30 };
  var CAPS = { weekday: 80, weekend: 160, holiday: 240 };

  var entries = [], settings = {}, editingId = null, el = null, onChange = null, toast = null;

  function $(id) { return (el || document).querySelector('#' + id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function thisMonth() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
  function todayCN() { var d = new Date(); return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日'; }
  function monthKey(s) { return String(s || '').slice(0, 7); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function fmt(n) { return (Math.round((Number(n) || 0) * 100) / 100).toString(); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function effHours(h) { h = Number(h) || 0; return h < 1 ? 0 : Math.ceil(h); }
  function subOf(type, hours) { var h = effHours(hours); return h <= 0 ? 0 : Math.min(h * (RATES[type] || 0), CAPS[type] || 0); }
  function changed() { if (onChange) onChange(); }
  // 同一天只留一条、保留时长最长那条（工作台统一口径）
  function normOT(list) {
    var fn = window.TQNormalizeOvertime;
    return typeof fn === 'function' ? fn(list) : (Array.isArray(list) ? list : []);
  }

  function load() {
    var raw = [];
    try { raw = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { raw = []; }
    entries = normOT(raw);
    // 历史重复数据：打开工具时自动合并并落盘
    if (JSON.stringify(entries) !== JSON.stringify(raw)) {
      try { localStorage.setItem(KEY, JSON.stringify(entries)); } catch (e) {}
    }
    try { settings = JSON.parse(localStorage.getItem(SET_KEY) || '{}'); } catch (e) { settings = {}; }
    // 月份默认跟随系统当前月：不再沿用持久化的旧月份（避免显示未来的 2027-01）
    settings.month = thisMonth();
    if (!settings.unit) settings.unit = '高新区党群工作部';
    try { localStorage.setItem(LS_CURRENT, JSON.stringify(USER)); } catch (e) {}
  }
  function saveEntries() { entries = normOT(entries); localStorage.setItem(KEY, JSON.stringify(entries)); changed(); }
  function saveSettings() { localStorage.setItem(SET_KEY, JSON.stringify(settings)); }

  // ---------- 按月结算口径 ----------
  // 某月是否已结：该月有记录且全部记录都标记 settled
  function monthSettled(month) {
    var arr = entries.filter(function (e) { return monthKey(e.date) === month; });
    return arr.length > 0 && arr.every(function (e) { return !!e.settled; });
  }
  // 一个月整体标记结算 / 撤销
  function settleMonth(month, to) {
    var n = 0;
    entries.forEach(function (e) { if (monthKey(e.date) === month && !!e.settled !== to) { e.settled = to; n++; } });
    if (n) saveEntries();
    return n;
  }
  // 全部未结月份的补贴总额（按月口径：未结月份整月补贴计入）
  function unpaidTotalAll() {
    var byMonth = {}, unknownMonth = 0;
    entries.forEach(function (e) {
      var m = monthKey(e.date) || 'unknown';
      var o = byMonth[m] || (byMonth[m] = { settled: true, sub: 0 });
      o.sub += subOf(e.type, e.hours);
      if (!e.settled) o.settled = false;
    });
    var sum = 0;
    Object.keys(byMonth).forEach(function (m) { if (!byMonth[m].settled) sum += byMonth[m].sub; });
    return sum;
  }
  // 供外部（首页卡片）读取的按月下钻数据
  function monthDetail(month) {
    var list = entries.filter(function (e) { return monthKey(e.date) === month; });
    var hours = 0, sub = 0;
    list.forEach(function (e) { hours += num(e.hours); sub += subOf(e.type, e.hours); });
    return { month: month, count: list.length, hours: hours, sub: sub, settled: list.length > 0 && list.every(function (e) { return !!e.settled; }) };
  }

  // 起止时间 → 有效小时（不满 1h 不计；满 1h 后整小时向上取整，支持跨天）
  function calcHours(start, end) {
    if (!start || !end) return 0;
    var a = start.split(':').map(Number), b = end.split(':').map(Number);
    var mins = (b[0] * 60 + b[1]) - (a[0] * 60 + a[1]);
    if (mins < 0) mins += 24 * 60;
    if (mins < 60) return 0;
    return Math.ceil(mins / 60);
  }
  function monthEntries() {
    var m = ($('fMonth') && $('fMonth').value) || settings.month || thisMonth();
    return entries.filter(function (e) { return monthKey(e.date) === m; }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
  }

  // ---------- 渲染骨架（只构建一次，后续只刷新动态区）----------
  function render(root, ctx) {
    el = root; onChange = ctx && ctx.onChange; toast = ctx && ctx.toast || function () {};
    load();
    var m = settings.month || thisMonth();
    el.innerHTML =
      '<div class="ot-hero">' +
        '<div><div class="ot-kicker">加班统计与补贴核算</div><h2>加班记录 · ' + m.replace('-', '年') + '月</h2>' +
        '<p>固定使用人：徐梦华（统侨科）　·　数据在云端与本机自动同步</p></div>' +
        '<div class="ot-hero-kpi"><div><b id="otKHours">0</b><i>本月小时</i></div><div><b id="otKSub">0</b><i>本月补贴（元）</i></div><div class="unpaid"><b id="otKUnpaid">0</b><i>未结算（元）</i></div></div>' +
      '</div>' +

      '<div class="ot-grid">' +
      '<section class="ot-card ot-form">' +
        '<div class="ot-head"><h3 id="otFormTitle">录入加班记录</h3><span class="ot-sub">起止时间自动换算时长</span></div>' +
        '<div class="ot-fields">' +
          '<label class="ot-field"><span>加班日期 *</span><input id="fDate" type="date"></label>' +
          '<div class="ot-autodetect" id="autoTip"></div>' +
          '<label class="ot-field"><span>加班类型 * <label class="ot-auto-switch"><input type="checkbox" id="fAuto" checked><i></i>自动识别</label></span><select id="fType"><option value="weekday">工作日（15元/h，封顶80）</option><option value="weekend">双休日（20元/h，封顶160）</option><option value="holiday">法定节假日（30元/h，封顶240）</option></select></label>' +
          '<label class="ot-field"><span>起始时间 *</span><input id="fStart" type="time" step="60"></label>' +
          '<label class="ot-field"><span>终止时间 *</span><input id="fEnd" type="time" step="60"></label>' +
          '<label class="ot-field wide"><span>加班事由</span><input id="fReason" placeholder="如：跟进侨联换届相关工作"></label>' +
        '</div>' +
        '<div class="ot-preview" id="hoursPreview">本次时长：<b>0</b> 小时（不满 1 小时不计，满 1 小时后按整小时向上取整）</div>' +
        '<div class="ot-tip" id="formTip"></div>' +
        '<div class="ot-actions"><button class="ot-btn primary" id="btnAdd">添加记录</button><button class="ot-btn ghost" id="btnClearForm">清空输入</button></div>' +
      '</section>' +

      '<section class="ot-card ot-list">' +
        '<div class="ot-head"><h3>本月记录</h3>' +
          '<div class="ot-monthctl"><button id="otPrev" title="上个月">‹</button><input id="fMonth" type="month" value="' + esc(m) + '"><button id="otNext" title="下个月">›</button></div></div>' +
        '<div class="ot-count" id="entryTotalHint"></div>' +
        '<div class="ot-tablewrap" id="entryTable"></div>' +
        '<div class="ot-actions end"><button class="ot-btn danger sm" id="btnClearMonth">清空本月</button></div>' +
      '</section>' +

      '<section class="ot-card ot-summary">' +
        '<div class="ot-head"><h3>本月汇总</h3><span class="ot-sub">按加班类型</span></div>' +
        '<div id="summaryBox"></div>' +
        '<div class="ot-settle" id="settleBox"></div>' +
      '</section>' +

      '<section class="ot-card ot-io">' +
        '<div class="ot-head"><h3>Excel 导入 / 导出</h3><span class="ot-sub">按统侨模板</span></div>' +
        '<p class="ot-note">导出生成含「公示表 + 发放表」的 Excel；导入可识别统侨模板中的公示表，按人按月覆盖更新，不影响其他人数据。</p>' +
        '<div class="ot-actions"><button class="ot-btn primary" id="btnExport">导出本月 Excel</button><button class="ot-btn ghost" id="btnImport">导入 Excel</button>' +
        '<button class="ot-btn danger sm" id="btnClearAll">清空全部</button><input type="file" id="fileImport" hidden accept=".xls,.xlsx">' +
        '<span class="bk-tip" id="otExportTip"></span></div>' +
        '<div class="ot-rule"><b>补贴口径</b>：工作日 15 元/h（当日封顶 80）；双休日 20 元/h（封顶 160）；法定节假日 30 元/h（封顶 240）。不满 1 小时不计，满 1 小时后按整小时向上取整。</div>' +
      '</section>' +
      '</div>';

    bind();
    syncTypeVisibility();
    refresh();
  }

  // 自动识别开关 ⇄ 类型下拉显隐：开→隐藏下拉（系统自动填），关→显示下拉（手动选）
  function syncTypeVisibility() {
    var sw = $('fAuto'), sel = $('fType');
    if (!sw || !sel) return;
    sel.style.display = sw.checked ? 'none' : '';
    var wrap = sel.parentNode;   // label.ot-field
    if (wrap) wrap.classList.toggle('auto-on', !!sw.checked);
  }

  // 根据日期自动识别加班类型（复用工作台官方节假日表），并套用补贴规则
  var autoForced = false;   // 用户手动改过类型后，本次录入不再自动覆盖
  function autoDetect(force) {
    var d = $('fDate'), sel = $('fType'), tip = $('autoTip');
    if (!d || !sel || !tip) return null;
    var date = d.value;
    var sw = $('fAuto');
    if (!date) { tip.textContent = ''; tip.className = 'ot-autodetect'; return null; }
    if (sw && !sw.checked) { tip.textContent = '自动识别已关闭，请手动选择类型'; tip.className = 'ot-autodetect off'; return null; }
    var fn = window.TQAutoDayType;
    if (typeof fn !== 'function') { tip.textContent = '识别服务未就绪，请手动选择类型'; tip.className = 'ot-autodetect off'; return null; }
    var r = fn(date);
    if (!r) { tip.textContent = ''; return null; }
    var manual = !!autoForced && !force;
    if (!autoForced || force) {
      sel.value = r.type;
      autoForced = false;
    }
    var sub = subOf(sel.value, calcHours(($('fStart') || {}).value, ($('fEnd') || {}).value));
    tip.className = 'ot-autodetect ok ' + sel.value;
    tip.innerHTML = '<span class="ot-auto-label">' + (manual ? '手动选择 · ' + (TYPE_LABEL[sel.value] || '') : '自动识别 · ' + esc(r.label)) + '</span>' +
      '<span class="ot-auto-reason">' + (manual ? '按日期建议：' + esc(r.label) + '（' + esc(r.reason) + '）' : esc(r.reason)) + '</span>' +
      (r.warn ? '<span class="ot-auto-warn">' + esc(r.warn) + '</span>' : '') +
      '<span class="ot-auto-sub">按此类型预计补贴 <b>¥' + fmt(sub) + '</b></span>';
    return r;
  }

  function updatePreview() {
    var h = calcHours(($('fStart') || {}).value, ($('fEnd') || {}).value);
    var node = $('hoursPreview'); if (!node) return h;
    node.innerHTML = '本次时长：<b>' + h + '</b> 小时（' + (h ? '不满 1 小时不计，满 1 小时后按整小时向上取整' : '不满 1 小时的不计加班，无需录入') + '）';
    return h;
  }

  function refresh() {
    if (!el) return;
    var list = monthEntries(), m = ($('fMonth').value || thisMonth());
    var hours = 0, sub = 0;
    list.forEach(function (e) { hours += num(e.hours); sub += subOf(e.type, e.hours); });
    var unpaidAll = unpaidTotalAll();   // 全部未结月份的补贴总额（按月口径）
    $('otKHours').textContent = fmt(hours);
    $('otKSub').textContent = fmt(sub);
    $('otKUnpaid').textContent = fmt(unpaidAll);
    $('entryTotalHint').textContent = list.length ? ('共 ' + list.length + ' 条 · 合计 ' + fmt(hours) + ' 小时 / ¥' + fmt(sub)) : '本月暂无记录，请在左侧录入或导入 Excel';

    if (!list.length) {
      $('entryTable').innerHTML = '<div class="ot-empty">本月暂无记录</div>';
    } else {
      var h = '<div class="ot-scroll"><table class="ot-table"><thead><tr><th>日期</th><th>类型</th><th>时长</th><th>起止</th><th>事由</th><th>操作</th></tr></thead><tbody>';
      list.forEach(function (e, i) {
        h += '<tr><td>' + esc(e.date) + '</td><td><span class="ot-tag ' + esc(e.type) + '">' + (TYPE_LABEL[e.type] || '其他') + '</span></td>' +
          '<td><b>' + fmt(e.hours) + '</b> h</td><td>' + esc(e.start || '') + '–' + esc(e.end || '') + '</td>' +
          '<td class="ot-reason">' + esc(e.reason || '—') + '</td>' +
          '<td class="ot-ops"><button data-edit="' + esc(e.id) + '">编辑</button><button class="del" data-del="' + esc(e.id) + '">删</button></td></tr>';
      });
      $('entryTable').innerHTML = h + '</tbody></table></div>';
      $$('#entryTable [data-edit]').forEach(function (b) { b.onclick = function () { startEdit(b.getAttribute('data-edit')); }; });
      $$('#entryTable [data-del]').forEach(function (b) { b.onclick = function () { delEntry(b.getAttribute('data-del')); }; });
    }

    // 按月结算：一个月整体已结/未结（工具只显示状态，结算操作在首页卡片完成）
    var settled = list.length > 0 && list.every(function (e) { return !!e.settled; });
    var sb = '<div class="ot-settle-sum month">' +
      '<div class="slict"><i>' + esc(m) + ' 结算状态</i><b class="' + (settled ? 'ok' : 'no') + '">' + (settled ? '✓ 本月已结' : '○ 本月未结') + '</b></div>' +
      '<div class="slict paid"><i>本月补贴</i><b>¥ ' + fmt(sub) + '</b></div></div>' +
      '<div class="ot-settle-hint">补贴按月结算，结算操作请到首页「加班结算」卡片办理。</div>';
    $('settleBox').innerHTML = sb;

    var by = { weekday: { h: 0, s: 0 }, weekend: { h: 0, s: 0 }, holiday: { h: 0, s: 0 } };
    list.forEach(function (e) { var k = by[e.type] ? e.type : 'weekday'; by[k].h += num(e.hours); by[k].s += subOf(e.type, e.hours); });
    var st = '<div class="ot-sumgrid">';
    ['weekday', 'weekend', 'holiday'].forEach(function (k) {
      st += '<div class="ot-sumcell"><span class="ot-tag ' + k + '">' + TYPE_LABEL[k] + '</span><b>' + fmt(by[k].h) + ' <i>小时</i></b><em>¥ ' + fmt(by[k].s) + '</em></div>';
    });
    st += '</div><div class="ot-sumtotal">合计 <b>' + fmt(hours) + ' 小时</b> · 补贴 <b>¥ ' + fmt(sub) + '</b></div>';
    $('summaryBox').innerHTML = st;
  }
  function $$(sel) { return Array.prototype.slice.call(el.querySelectorAll(sel)); }

  function startEdit(id) {
    var e = entries.filter(function (x) { return x.id === id; })[0]; if (!e) return;
    editingId = id;
    autoForced = true;   // 编辑已有记录：保留原类型，不自动篡改
    $('fDate').value = e.date; $('fType').value = e.type;
    $('fStart').value = e.start || ''; $('fEnd').value = e.end || ''; $('fReason').value = e.reason || '';
    $('btnAdd').textContent = '保存修改'; $('otFormTitle').textContent = '编辑加班记录';
    updatePreview();
    // 显示识别建议，但不覆盖原类型
    var tip = $('autoTip'); if (tip && tip.classList.contains('ok')) {
      var lb = tip.querySelector('.ot-auto-label');
      if (lb) lb.textContent = '原记录类型 · ' + (TYPE_LABEL[e.type] || '');
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function clearForm() {
    editingId = null; autoForced = false; $('fDate').value = ''; $('fType').value = 'weekday';
    $('fStart').value = ''; $('fEnd').value = ''; $('fReason').value = '';
    $('btnAdd').textContent = '添加记录'; $('otFormTitle').textContent = '录入加班记录';
    $('formTip').textContent = '';
    var tip = $('autoTip'); if (tip) { tip.textContent = ''; tip.className = 'ot-autodetect'; }
    syncTypeVisibility();
    updatePreview();
  }
  function addOrUpdate() {
    var date = $('fDate').value, type = $('fType').value, start = $('fStart').value, end = $('fEnd').value;
    var hours = calcHours(start, end), tip = $('formTip');
    if (!date) { tip.textContent = '请选择加班日期'; return; }
    if (!start || !end) { tip.textContent = '请填写起止时间'; return; }
    if (!(hours > 0)) { tip.textContent = '起止时间换算后需满 1 小时才算加班'; return; }
    tip.textContent = '';
    var wasEditing = !!editingId;
    var old = editingId ? entries.filter(function (x) { return x.id === editingId; })[0] : null;
    var rec = { id: editingId || uid(), name: USER.name, dept: USER.dept, date: date, type: type, hours: hours, start: start, end: end, reason: $('fReason').value.trim(), settled: old ? !!old.settled : false };
    // 同一天只允许一条：若当天已有更长（或相同）时长的记录，保留原来那条
    var conflict = null;
    entries.forEach(function (x) {
      if (x && x.date === date && x.id !== rec.id && (!conflict || num(x.hours) > num(conflict.hours))) conflict = x;
    });
    if (conflict && num(conflict.hours) >= hours) {
      tip.textContent = '当天已有一条 ' + fmt(conflict.hours) + ' 小时的记录，按规则保留时长更长的那条';
      return;
    }
    if (conflict) entries = entries.filter(function (x) { return !(x && x.date === date && x.id !== rec.id); });
    if (editingId) {
      var i = -1; entries.forEach(function (x, j) { if (x.id === editingId) i = j; });
      if (i >= 0) entries[i] = rec;
    } else entries.push(rec);
    saveEntries();
    if (monthKey(date) !== $('fMonth').value) { $('fMonth').value = monthKey(date); settings.month = monthKey(date); saveSettings(); }
    clearForm(); refresh(); toast(wasEditing ? '已更新记录' : '已添加记录');
  }
  function delEntry(id) {
    if (!window.confirm('确定删除这条记录？')) return;
    entries = entries.filter(function (x) { return x.id !== id; });
    saveEntries(); refresh(); toast('已删除');
  }
  function toggleSettle(id) {
    var e = entries.filter(function (x) { return x.id === id; })[0]; if (!e) return;
    e.settled = !e.settled;
    saveEntries(); refresh(); toast(e.settled ? '已标记为结算' : '已撤销结算');
  }
  function settleAll(to) {
    var m = $('fMonth').value || thisMonth();
    var n = 0;
    entries.forEach(function (e) { if (monthKey(e.date) === m && !!e.settled !== to) { e.settled = to; n++; } });
    if (!n) { toast('本月没有需要变更的记录'); return; }
    saveEntries(); refresh(); toast((to ? '已结算本月 ' : '已撤销本月 ') + n + ' 条');
  }
  function shiftMonth(d) {
    var p = ($('fMonth').value || thisMonth()).split('-'), y = +p[0], m = +p[1] - 1 + d;
    if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; }
    $('fMonth').value = y + '-' + pad(m + 1); settings.month = $('fMonth').value; saveSettings(); refresh();
  }

  // ---------- Excel 导出 / 导入（原工具完整逻辑）----------
  function b64ToBuf(b64) { var bin = atob(b64), arr = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i); return arr.buffer; }
  function exportXlsx() {
    var list = monthEntries();
    if (!list.length) { toast('本月暂无记录，无法导出'); return; }
    var y = +settings.month.split('-')[0], mo = +settings.month.split('-')[1], today = todayCN();
    status('正在加载 Excel 组件…');
    loadExcelLibs().then(function () {
      var G = window.XLSXGen;
      if (!G || !window.TQ_TEMPLATE_B64) throw new Error('模板未加载');
      status('正在生成 Excel，请稍候…');
      // 关键：fillTemplate 是 async，必须 await 后再取 buf，否则下载到的是空表格
      return G.fillTemplate({ year: y, month: mo, unit: settings.unit, pubStart: today, pubEnd: today, makeDate: today, timeStr: today }, list, b64ToBuf(window.TQ_TEMPLATE_B64))
        .then(function (res) {
          G.downloadXlsx(res.buf, '统侨加班_' + y + '-' + pad(mo) + '月_公示表+发放表.xlsx');
          toast('已导出 ' + y + '年' + mo + '月表格（补贴合计 ' + res.subT + ' 元）');
          status('');
        });
    }).catch(function (err) {
      status('');
      alert('导出失败：' + (err && err.message ? err.message : err));
    });
  }
  function status(msg) { var s = $('otExportTip'); if (s) s.textContent = msg || ''; }
  function excelDate(v) {
    if (v == null || v === '') return '';
    if (v instanceof Date) return v.getFullYear() + '-' + pad(v.getMonth() + 1) + '-' + pad(v.getDate());
    var s = Number(v); if (!isFinite(s)) { var d = new Date(String(v)); return isNaN(d) ? '' : d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    var d2 = new Date((s - 25569) * 86400000); return isNaN(d2) ? '' : d2.getFullYear() + '-' + pad(d2.getMonth() + 1) + '-' + pad(d2.getDate());
  }
  function fracTime(v) {
    if (v == null || v === '') return '';
    if (v instanceof Date) return pad(v.getHours()) + ':' + pad(v.getMinutes());
    var s = String(v).trim(); if (/^\d{1,2}:\d{2}/.test(s)) return s.slice(0, 5);
    var f = Number(v); if (!isFinite(f) || f < 0 || f >= 1) return '';
    var t = Math.round(f * 24 * 60); return pad(Math.floor(t / 60)) + ':' + pad(t % 60);
  }
  function parseRows(rows) {
    var head = -1;
    for (var i = 0; i < rows.length; i++) { var j = (rows[i] || []).map(String).join(' '); if (j.indexOf('姓名') >= 0 && j.indexOf('加班日期') >= 0) { head = i; break; } }
    if (head < 0) return [];
    var out = [];
    for (var r = head + 1; r < rows.length; r++) {
      var row = rows[r] || [];
      var c02 = [row[0], row[1], row[2]].map(function (x) { return String(x == null ? '' : x).trim(); });
      if (c02.some(function (v) { return v === '小计' || v === '合计'; })) break;
      if (String(row[0] == null ? '' : row[0]).indexOf('制表') >= 0) break;
      var name = c02[2]; if (!name) continue;
      var date = excelDate(row[3]); if (!date) continue;
      var dept = c02[1], wk = num(row[4]), we = num(row[5]), ho = num(row[6]);
      var start = fracTime(row[7]), end = fracTime(row[8]), reason = String(row[9] == null ? '' : row[9]).trim();
      function mk(type, h) { return { id: uid(), name: name, dept: dept, date: date, type: type, hours: Math.round(h * 100) / 100, start: start, end: end, reason: reason, settled: false }; }
      if (wk > 0) out.push(mk('weekday', wk)); if (we > 0) out.push(mk('weekend', we)); if (ho > 0) out.push(mk('holiday', ho));
    }
    return out;
  }
  function importFile(file) {
    status('正在加载 Excel 组件…');
    loadExcelLibs().then(function () {
      var fr = new FileReader();
      fr.onload = function (ev) {
      try {
        var XLSXL = window.XLSX;
        if (!XLSXL) throw new Error('导入组件未加载');
        var wb = XLSXL.read(ev.target.result, { type: 'array' });
        var sn = wb.SheetNames.filter(function (n) { return String(n).indexOf('公示') >= 0; })[0] || wb.SheetNames[0];
        var rows = XLSXL.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: '' });
        var parsed = parseRows(rows);
        if (!parsed.length) { alert('未识别到公示表加班记录，请确认是统侨模板（含「公示表」工作表）'); return; }
        var months = {};
        parsed.forEach(function (e) { (months[e.name] = months[e.name] || {})[monthKey(e.date)] = 1; });
        Object.keys(months).forEach(function (name) {
          var k = 'tq_entries_' + encodeURIComponent(name), old = [];
          try { old = JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { old = []; }
          old = old.filter(function (x) { return !months[name][monthKey(x.date)]; });
          // 同一天重复时保留时长最长的那条
          localStorage.setItem(k, JSON.stringify(normOT(old.concat(parsed.filter(function (e) { return e.name === name; })))));
        });
        load(); refresh(); changed();
        status('');
        toast('已导入 ' + parsed.length + ' 条记录（' + Object.keys(months).length + ' 人）');
      } catch (err) { status(''); alert('导入失败：' + (err && err.message ? err.message : err)); }
      };
      fr.readAsArrayBuffer(file);
    }).catch(function (err) { status(''); alert('导入失败：' + (err && err.message ? err.message : err)); });
  }

  function bind() {
    // 改时间/日期：只按当前类型刷新预计补贴；若用户已手动锁定类型则不覆盖
    $('fStart').addEventListener('change', function () { updatePreview(); autoDetect(false); });
    $('fEnd').addEventListener('change', function () { updatePreview(); autoDetect(false); });
    $('fDate').addEventListener('change', function () { autoDetect(false); });
    // 日期框统一用工作台自绘日历：单击弹出（标周末/法定节假日/调休上班），双击手输
    if (window.TQDatePicker) {
      window.TQDatePicker.attach($('fDate'), { placeholder: '单击选日期，双击手输' });
    }
    // 开关切换是用户主动操作：解除锁定、切换类型下拉显隐并强制刷新
    $('fAuto').addEventListener('change', function () { autoForced = false; syncTypeVisibility(); autoDetect(true); });
    // 用户手动改类型：本次录入不再自动覆盖，但仍显示识别建议
    $('fType').addEventListener('change', function () {
      var tip = $('autoTip');
      if (tip && tip.classList.contains('ok')) {
        autoForced = true;
        var sub = subOf(this.value, calcHours(($('fStart') || {}).value, ($('fEnd') || {}).value));
        var b = tip.querySelector('.ot-auto-sub b');
        if (b) b.textContent = '¥' + fmt(sub);
        var lb = tip.querySelector('.ot-auto-label');
        if (lb) lb.textContent = '手动选择 · ' + (TYPE_LABEL[this.value] || '');
      }
    });
    $('btnAdd').onclick = addOrUpdate;
    $('btnClearForm').onclick = clearForm;
    $('fMonth').onchange = function () { settings.month = this.value; saveSettings(); refresh(); };
    $('otPrev').onclick = function () { shiftMonth(-1); };
    $('otNext').onclick = function () { shiftMonth(1); };
    $('btnClearMonth').onclick = function () {
      var m = $('fMonth').value;
      if (!window.confirm('确定清空 ' + m + ' 本月所有记录？')) return;
      entries = entries.filter(function (e) { return monthKey(e.date) !== m; }); saveEntries(); refresh(); toast('已清空本月');
    };
    $('btnClearAll').onclick = function () {
      if (!window.confirm('确定清空本人全部数据？此操作不可恢复。')) return;
      entries = []; saveEntries(); refresh(); toast('已清空全部');
    };
    $('btnExport').onclick = exportXlsx;
    $('btnImport').onclick = function () { $('fileImport').click(); };
    $('fileImport').onchange = function () { if (this.files[0]) importFile(this.files[0]); this.value = ''; };
  }

  window.TQNativeOvertime = { render: render };
})();
