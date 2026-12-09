/* 统侨科工作台 · 公文写作素材库 v1
 * 读取本地 govdoc/ 目录，不上传、不联网；可搜索、预览、复制、引用到 AI 助手。
 */
(function () {
  'use strict';
  var root = null, toast = null, items = [], cats = [], activeCat = '', keyword = '', activePath = '';

  function $(s) { return root.querySelector(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function status(m) { var s = $('#gdStatus'); if (s) s.textContent = m; }

  function render(host, ctx) {
    root = host; toast = (ctx && ctx.toast) || function () {};
    root.innerHTML =
      '<div class="cv-hero"><div><div class="ot-kicker">公文写作</div><h2>党政机关公文写作素材库</h2>' +
      '<p>158 份范文、案例、金句与统侨/政务定向素材，全部保存在本机。选中素材可复制，或一键引用到 AI 助手。</p></div>' +
      '<div class="cv-badge" id="gdCount">加载中…</div></div>' +
      '<div class="gd-wrap">' +
        '<aside class="gd-side"><div class="gd-side-h">素材分类</div><div id="gdCats"></div></aside>' +
        '<section class="gd-main">' +
          '<div class="gd-bar"><input id="gdSearch" placeholder="搜索标题、分类、关键词，例如：统战 / 半年总结 / 通知" />' +
          '<button class="ot-btn ghost" id="gdCopy">复制当前素材</button>' +
          '<button class="ot-btn primary" id="gdQuote">引用到 AI 助手</button></div>' +
          '<div class="gd-status" id="gdStatus">正在读取素材索引…</div>' +
          '<div class="gd-body"><div class="gd-list" id="gdList"></div><div class="gd-view"><pre id="gdText">选择左侧素材查看内容</pre></div></div>' +
        '</section>' +
      '</div>';

    $('#gdSearch').oninput = function () { keyword = this.value.trim(); drawList(); };
    $('#gdCopy').onclick = copyCurrent;
    $('#gdQuote').onclick = quoteCurrent;
    load();
  }

  function load() {
    fetch('govdoc/manifest.json?v=41').then(function (r) {
      if (!r.ok) throw new Error('索引加载失败');
      return r.json();
    }).then(function (d) {
      items = d.items || [];
      var c = {};
      items.forEach(function (x) { c[x.cat] = (c[x.cat] || 0) + 1; });
      cats = Object.keys(c).sort();
      $('#gdCount').textContent = items.length + ' 份素材 · 本机';
      drawCats(); drawList();
      status('共 ' + items.length + ' 份素材，点标题查看，搜索可直接定位内容线索。');
    }).catch(function (e) {
      status('素材索引加载失败：' + e.message);
    });
  }

  function drawCats() {
    var all = ['<button class="gd-cat' + (activeCat ? '' : ' on') + '" data-cat="">全部 ' + items.length + '</button>'];
    cats.forEach(function (c) {
      var n = items.filter(function (x) { return x.cat === c; }).length;
      all.push('<button class="gd-cat' + (activeCat === c ? ' on' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + ' ' + n + '</button>');
    });
    $('#gdCats').innerHTML = all.join('');
    $$('#gdCats .gd-cat').forEach(function (b) {
      b.onclick = function () { activeCat = b.getAttribute('data-cat'); drawCats(); drawList(); };
    });
  }
  function $$(s) { return Array.prototype.slice.call(root.querySelectorAll(s)); }

  function visible() {
    return items.filter(function (x) {
      if (activeCat && x.cat !== activeCat) return false;
      if (!keyword) return true;
      var k = keyword.toLowerCase();
      return (x.title + ' ' + x.cat + ' ' + x.path).toLowerCase().indexOf(k) >= 0;
    });
  }
  function drawList() {
    var list = visible();
    $('#gdList').innerHTML = list.length ? list.map(function (x) {
      return '<button class="gd-item' + (activePath === x.path ? ' on' : '') + '" data-path="' + esc(x.path) + '">' +
        '<b>' + esc(x.title) + '</b><i>' + esc(x.cat) + ' · ' + esc(x.path) + '</i></button>';
    }).join('') : '<div class="gd-empty">没有匹配素材，换个关键词试试。</div>';
    $$('#gdList .gd-item').forEach(function (b) {
      b.onclick = function () { openDoc(b.getAttribute('data-path')); };
    });
  }
  function openDoc(path) {
    activePath = path;
    drawList();
    status('正在打开素材…');
    fetch('govdoc/' + encodeURI(path) + '?v=41').then(function (r) {
      if (!r.ok) throw new Error('素材读取失败');
      return r.text();
    }).then(function (txt) {
      $('#gdText').textContent = txt;
      var it = items.filter(function (x) { return x.path === path; })[0];
      status('已打开：' + (it ? it.title : path) + '（' + txt.length + ' 字）');
    }).catch(function (e) { $('#gdText').textContent = '读取失败：' + e.message; });
  }
  function current() {
    var it = items.filter(function (x) { return x.path === activePath; })[0];
    return { item: it, text: $('#gdText').textContent || '' };
  }
  function copyCurrent() {
    var c = current();
    if (!c.item || c.text.indexOf('读取失败') === 0) { toast('请先选择一个素材'); return; }
    copyText(c.text);
    toast('素材已复制');
  }
  function quoteCurrent() {
    var c = current();
    if (!c.item || c.text.indexOf('读取失败') === 0) { toast('请先选择一个素材'); return; }
    try {
      localStorage.setItem('tq_ai_quote', JSON.stringify({ title: c.item.title, path: c.item.path, text: c.text.slice(0, 12000), at: Date.now() }));
      toast('已引用到 AI 助手，去 AI 助手发消息即可用上');
      status('已引用《' + c.item.title + '》到 AI 助手（系统提示词，不改你的输入）。');
    } catch (e) { toast('引用失败：' + e.message); }
  }
  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t);
    var ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  window.TQNativeGovDoc = { render: render };
})();
