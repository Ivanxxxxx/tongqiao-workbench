/* 统侨科工作台 · 核心逻辑
 * 所有个性化配置存本机 localStorage，不联网、不入库。
 * 功能原生融入：模块在本应用内切换显示，不做外链跳转。
 */
(function () {
  'use strict';

  // ---------- 默认数据 ----------
  var DEFAULT_TOOLS = [
    { id: 'overtime', name: '加班统计与补贴核算', cat: '业务工具', desc: '录入加班、自动算补贴、按统侨模板导出公示表与发放表 Excel', icon: '⏱', color: '#2f6fed', type: 'module', path: 'modules/overtime/index.html', group: '常用工具', show: true, pinned: true },
    { id: 'seating', name: '宴席排座', cat: '业务工具', desc: '名单导入、四种场景一键排位、导出 PNG 与座位清单 Excel', icon: '🍽', color: '#0d9488', type: 'module', path: 'modules/seating/index.html', group: '常用工具', show: true, pinned: true }
  ];
  var DEFAULT_CFG = {
    theme: 'light',
    brand: '#2f6fed',
    density: 1,
    siteName: '统侨科工作台',
    greeting: '你好，今天也把事情安排得明明白白。',
    tools: DEFAULT_TOOLS,
    todos: [],
    links: [
      { name: ' to be continued（可自行添加）', url: '#' }
    ],
    note: ''
  };

  // ---------- 存储 ----------
  var KEY = 'tq_workbench_cfg_v1';
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return JSON.parse(JSON.stringify(DEFAULT_CFG));
      var cfg = JSON.parse(raw);
      // 兼容性：补齐缺失字段（迭代新增功能时老配置不丢）
      Object.keys(DEFAULT_CFG).forEach(function (k) {
        if (cfg[k] === undefined) cfg[k] = JSON.parse(JSON.stringify(DEFAULT_CFG[k]));
      });
      return cfg;
    } catch (e) { return JSON.parse(JSON.stringify(DEFAULT_CFG)); }
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(cfg)); }
  var cfg = load();

  // ---------- DOM 工具 ----------
  function $(s) { return document.querySelector(s); }
  function $$(s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var toastTimer;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  // ---------- 主题应用 ----------
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', cfg.theme);
    document.documentElement.style.setProperty('--brand', cfg.brand);
    document.documentElement.style.setProperty('--brand-d', shade(cfg.brand, -22));
    document.documentElement.style.setProperty('--density', cfg.density);
    document.title = cfg.siteName || '工作台';
    var logo = document.querySelector('.brand h1'); if (logo) logo.textContent = cfg.siteName || '工作台';
  }
  function shade(hex, amt) {
    var h = hex.replace('#', '');
    if (h.length !== 6) return hex;
    var r = parseInt(h.slice(0, 2), 16) + amt, g = parseInt(h.slice(2, 4), 16) + amt, b = parseInt(h.slice(4, 6), 16) + amt;
    r = Math.max(0, Math.min(255, r)); g = Math.max(0, Math.min(255, g)); b = Math.max(0, Math.min(255, b));
    return '#' + [r, g, b].map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join('');
  }

  // ---------- 导航渲染 ----------
  function renderNav(active) {
    var box = $('#navModules');
    var shown = cfg.tools.filter(function (t) { return t.show !== false; });
    box.innerHTML = '<button class="nav-item ' + (active === 'home' ? 'active' : '') + '" data-view="home"><span class="ico">⌂</span><span>首页</span></button>' +
      shown.map(function (t) {
        return '<button class="nav-item ' + (active === t.id ? 'active' : '') + '" data-view="' + esc(t.id) + '"><span class="ico">' + esc(t.icon) + '</span><span>' + esc(t.name) + '</span></button>';
      }).join('');
    // 固定项（待办/网址/便签）也要正确高亮或取消高亮
    $$('#nav .nav-item').forEach(function (b) {
      var v = b.getAttribute('data-view');
      b.classList.toggle('active', v === active);
      b.onclick = function () { route(v); };
    });
  }
  function setCrumb(name) { $('#crumb').innerHTML = '工作区 / <b>' + esc(name) + '</b>'; }

  // ---------- 路由 ----------
  var currentFrame = null;
  function route(view) {
    stopSort();
    var tool = cfg.tools.filter(function (t) { return t.id === view; })[0];
    if (view === 'home') {
      renderNav('home'); setCrumb('首页'); renderHome();
    } else if (tool) {
      renderNav(view); setCrumb(tool.name); renderModule(tool);
    } else if (view === 'todo' || view === 'links' || view === 'note') {
      renderNav(view);
      setCrumb({ todo: '待办清单', links: '常用网址', note: '便签' }[view]);
      renderWidget(view);
    }
    $('#content').scrollTop = 0;
  }

  // ---------- 首页 ----------
  function renderHome() {
    var c = $('#content');
    var shown = cfg.tools.filter(function (t) { return t.show !== false; });
    var groups = {};
    shown.forEach(function (t) { var g = t.group || '未分组'; (groups[g] = groups[g] || []).push(t); });
    var html = '<div class="hero"><h2>' + esc(cfg.siteName || '工作台') + '</h2><p>' + esc(cfg.greeting || '') + '</p></div>';

    Object.keys(groups).forEach(function (g) {
      html += '<section class="group"><div class="group-head"><h3>' + esc(g) + '</h3><span class="count">' + groups[g].length + '</span><span class="line"></span></div><div class="cards">';
      groups[g].forEach(function (t) {
        html += '<div class="card" draggable="true" data-id="' + esc(t.id) + '">' +
          (t.pinned ? '<span class="pin">📌</span>' : '') +
          '<div class="card-top"><div class="icon" style="background:' + esc(t.color) + '">' + esc(t.icon) + '</div>' +
          '<div><div class="title">' + esc(t.name) + '</div><div class="cat">' + esc(t.cat || '') + '</div></div></div>' +
          '<div class="desc">' + esc(t.desc || '') + '</div>' +
          '<div class="card-foot"><span class="pill">内部功能</span><span class="grip" title="拖动排序">⠿</span></div></div>';
      });
      html += '</div></section>';
    });
    html += '<section class="group"><div class="cards"><button class="add-card" id="addTool"><span class="plus">＋</span><span>添加工具 / 新功能</span></button></div></section>';
    c.innerHTML = html;

    $$('.card', c).forEach(function (el) {
      el.onclick = function (e) {
        if (e.target.classList.contains('grip')) return;
        route(el.getAttribute('data-id'));
      };
    });
    $('#addTool').onclick = function () { openDrawer('tools'); };
    initSort();
  }

  // 模块内打开（原生内嵌，不做外链跳转）
  function renderModule(tool) {
    var c = $('#content');
    c.innerHTML = '<div class="module-frame">' +
      '<div class="module-bar"><button class="back" id="modBack">← 返回工作台</button>' +
      '<span class="name">' + esc(tool.icon) + ' ' + esc(tool.name) + '</span>' +
      '<span class="tip">工作台内置功能 · 数据保存在本机</span></div>' +
      '<iframe class="module-app" id="modFrame" src="' + esc(tool.path) + '" title="' + esc(tool.name) + '"></iframe></div>';
    $('#modBack').onclick = function () { route('home'); };
    var f = $('#modFrame');
    f.style.height = Math.max(560, (window.innerHeight - 190)) + 'px';
    f.onload = function () {
      try {
        var d = f.contentDocument;
        if (d && d.body) {
          var h = Math.max(560, d.body.scrollHeight + 40);
          f.style.height = Math.min(h, window.innerHeight * 3) + 'px';
        }
      } catch (e) {}
    };
  }

  // ---------- 小组件 ----------
  function renderWidget(view) {
    var c = $('#content');
    if (view === 'todo') {
      var items = cfg.todos.map(function (t, i) {
        return '<div class="todo-item ' + (t.done ? 'done' : '') + '" data-i="' + i + '">' +
          '<input type="checkbox" ' + (t.done ? 'checked' : '') + '><span class="txt">' + esc(t.text) + '</span>' +
          '<button class="x" title="删除">✕</button></div>';
      }).join('');
      c.innerHTML = '<div class="hero"><h2>待办清单</h2><p>想到什么随手记，勾掉就归档。只存在这台设备上。</p></div>' +
        '<div class="widgets"><div class="widget"><h3>✓ 我的待办</h3>' + (items || '<div style="color:var(--soft);font-size:13px">还没有待办，下面添加一条</div>') +
        '<div class="inline-add"><input id="todoInput" placeholder="输入待办事项，回车添加"><button id="todoAdd">添加</button></div></div></div>';
      $$('.todo-item', c).forEach(function (row) {
        var i = +row.getAttribute('data-i');
        row.querySelector('input').onchange = function () { cfg.todos[i].done = this.checked; save(); renderWidget('todo'); };
        row.querySelector('.x').onclick = function () { cfg.todos.splice(i, 1); save(); renderWidget('todo'); };
      });
      function add() { var v = $('#todoInput').value.trim(); if (!v) return; cfg.todos.push({ text: v, done: false }); save(); renderWidget('todo'); }
      $('#todoAdd').onclick = add;
      $('#todoInput').onkeydown = function (e) { if (e.key === 'Enter') add(); };
    } else if (view === 'links') {
      var links = cfg.links.filter(function (l) { return l.url && l.url !== '#'; }).map(function (l, i) {
        return '<div class="link-item"><span>🔗</span><a href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.name) + '</a><button class="x" title="删除">✕</button></div>';
      }).join('');
      c.innerHTML = '<div class="hero"><h2>常用网址</h2><p>常去的网站收在这里，一点就开。</p></div>' +
        '<div class="widgets"><div class="widget"><h3>🔗 网址收藏</h3>' + (links || '<div style="color:var(--soft);font-size:13px">还没有网址，下面添加</div>') +
        '<div class="inline-add"><input id="linkName" placeholder="名称" style="max-width:120px"><input id="linkUrl" placeholder="https://..."><button id="linkAdd">添加</button></div></div></div>';
      $$('.link-item', c).forEach(function (row, idx) {
        row.querySelector('.x').onclick = function () {
          var real = cfg.links.filter(function (l) { return l.url && l.url !== '#'; });
          var target = real[idx]; var at = cfg.links.indexOf(target); cfg.links.splice(at, 1); save(); renderWidget('links');
        };
      });
      $('#linkAdd').onclick = function () {
        var n = $('#linkName').value.trim(), u = $('#linkUrl').value.trim();
        if (!n || !u) { toast('名称和网址都要填'); return; }
        if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
        cfg.links.push({ name: n, url: u }); save(); renderWidget('links'); toast('已添加');
      };
    } else if (view === 'note') {
      c.innerHTML = '<div class="hero"><h2>便签</h2><p>随手写，自动保存，只留在这台设备。</p></div>' +
        '<div class="widgets"><div class="widget" style="grid-column:1/-1"><h3>✎ 我的便签 <span class="note-save" id="noteSave"></span></h3>' +
        '<textarea class="note-area" id="noteArea" placeholder="在这里写点什么...">' + esc(cfg.note || '') + '</textarea></div></div>';
      var area = $('#noteArea');
      area.oninput = function () {
        cfg.note = area.value; save();
        var s = $('#noteSave'); s.textContent = '已保存 ✓';
        clearTimeout(area._t); area._t = setTimeout(function () { s.textContent = ''; }, 1200);
      };
    }
  }

  // ---------- 拖动排序 ----------
  var dragId = null;
  function initSort() {
    $$('.card').forEach(function (el) {
      el.ondragstart = function (e) { dragId = el.getAttribute('data-id'); el.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; };
      el.ondragend = function () { el.classList.remove('dragging'); $$('.card').forEach(function (x) { x.classList.remove('drop-target'); }); };
      el.ondragover = function (e) { e.preventDefault(); el.classList.add('drop-target'); };
      el.ondragleave = function () { el.classList.remove('drop-target'); };
      el.ondrop = function (e) {
        e.preventDefault(); el.classList.remove('drop-target');
        var targetId = el.getAttribute('data-id');
        if (!dragId || dragId === targetId) return;
        var from = -1, to = -1;
        cfg.tools.forEach(function (t, i) { if (t.id === dragId) from = i; if (t.id === targetId) to = i; });
        if (from < 0 || to < 0) return;
        var moved = cfg.tools.splice(from, 1)[0];
        cfg.tools.splice(to, 0, moved);
        save(); renderHome(); toast('顺序已保存');
      };
    });
  }
  function stopSort() { dragId = null; }

  // ---------- 自定义抽屉 ----------
  function openDrawer(tab) {
    var mask = $('#drawerMask'), d = $('#drawer');
    mask.hidden = false;
    d.innerHTML = '<button class="drawer-close" id="dClose">✕</button><h2>自定义工作台</h2><p class="dsub">所有改动只存在这台设备，刷新不丢</p>' +
      '<div class="seg" style="margin-bottom:20px">' +
      '<button data-tab="basic">基本</button><button data-tab="theme">外观</button><button data-tab="tools">工具</button><button data-tab="data">数据</button></div>' +
      '<div id="dBody"></div>';
    $('#dClose').onclick = closeDrawer;
    mask.onclick = function (e) { if (e.target === mask) closeDrawer(); };
    $$('#drawer .seg button').forEach(function (b) {
      b.onclick = function () {
        $$('#drawer .seg button').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on'); renderTab(b.getAttribute('data-tab'));
      };
      if (b.getAttribute('data-tab') === tab) b.click(); else { b.classList.remove('on'); }
    });
    if (!tab) { $$('#drawer .seg button')[0].click(); }
  }
  function closeDrawer() { $('#drawerMask').hidden = true; }

  function renderTab(tab) {
    var b = $('#dBody');
    if (tab === 'basic') {
      b.innerHTML = '<div class="field"><label>工作台名称</label><input type="text" id="fName" value="' + esc(cfg.siteName) + '"></div>' +
        '<div class="field"><label>首页问候语</label><input type="text" id="fGreet" value="' + esc(cfg.greeting) + '"></div>' +
        '<div class="hint">名称与问候语会显示在首页顶部，改完即时生效。</div>';
      $('#fName').oninput = function () { cfg.siteName = this.value; save(); applyTheme(); };
      $('#fGreet').oninput = function () { cfg.greeting = this.value; save(); };
    } else if (tab === 'theme') {
      b.innerHTML = '<div class="field"><label>主题风格</label><div class="seg" id="themeSeg">' +
        ['light:明亮', 'dark:深色', 'warm:暖 paper', 'green:青绿'].map(function (x) {
          var v = x.split(':'); return '<button data-v="' + v[0] + '" class="' + (cfg.theme === v[0] ? 'on' : '') + '">' + v[1] + '</button>';
        }).join('') + '</div></div>' +
        '<div class="field"><label>主题色</label><div class="swatch" id="brandSw">' +
        ['#2f6fed', '#0d9488', '#7c3aed', '#d97706', '#dc2626', '#0891b2'].map(function (c) {
          return '<button data-v="' + c + '" style="background:' + c + '" class="' + (cfg.brand.toLowerCase() === c ? 'on' : '') + '"></button>';
        }).join('') + '</div></div>' +
        '<div class="field"><label>卡片密度</label><div class="seg" id="densSeg">' +
        [[0.85, '紧凑'], [1, '标准'], [1.15, '宽松']].map(function (x) {
          return '<button data-v="' + x[0] + '" class="' + (cfg.density == x[0] ? 'on' : '') + '">' + x[1] + '</button>';
        }).join('') + '</div></div>';
      $('#themeSeg').onclick = function (e) {
        var btn = e.target.closest('button'); if (!btn) return;
        cfg.theme = btn.getAttribute('data-v'); save(); applyTheme();
        $$('#themeSeg button').forEach(function (x) { x.classList.remove('on'); }); btn.classList.add('on');
      };
      $('#brandSw').onclick = function (e) {
        var btn = e.target.closest('button'); if (!btn) return;
        cfg.brand = btn.getAttribute('data-v'); save(); applyTheme();
        $$('#brandSw button').forEach(function (x) { x.classList.remove('on'); }); btn.classList.add('on');
      };
      $('#densSeg').onclick = function (e) {
        var btn = e.target.closest('button'); if (!btn) return;
        cfg.density = parseFloat(btn.getAttribute('data-v')); save(); applyTheme();
        $$('#densSeg button').forEach(function (x) { x.classList.remove('on'); }); btn.classList.add('on');
      };
    } else if (tab === 'tools') {
      var list = cfg.tools.map(function (t, i) {
        return '<div class="tool-edit-item"><span>' + esc(t.icon) + '</span><span class="t">' + esc(t.name) + '</span>' +
          '<label class="sw"><input type="checkbox" data-i="' + i + '" ' + (t.show !== false ? 'checked' : '') + '>显示</label>' +
          '<button data-del="' + i + '">删</button></div>';
      }).join('');
      b.innerHTML = '<div class="field"><label>工具显示 / 隐藏</label>' + list + '</div>' +
        '<button class="drow"><span class="btn primary" id="addNewTool">＋ 新增工具</span></button>' +
        '<div class="hint">隐藏只是不在首页显示，功能仍保留。删除会移除该工具配置。拖动首页卡片可排序。新增工具请填名称与入口路径（工作台内的相对路径）。</div>' +
        '<div id="newToolForm"></div>';
      $$('.tool-edit-item input').forEach(function (cb) {
        cb.onchange = function () { cfg.tools[+cb.getAttribute('data-i')].show = cb.checked; save(); renderNav('home'); };
      });
      $$('.tool-edit-item button[data-del]').forEach(function (btn) {
        btn.onclick = function () {
          var i = +btn.getAttribute('data-del');
          if (i < 2 && (cfg.tools[i].id === 'overtime' || cfg.tools[i].id === 'seating')) { toast('内置功能不能删除'); return; }
          cfg.tools.splice(i, 1); save(); renderTab('tools'); renderNav('home'); toast('已移除');
        };
      });
      $('#addNewTool').onclick = function () {
        $('#newToolForm').innerHTML = '<div class="field" style="margin-top:16px"><label>名称</label><input type="text" id="ntName" placeholder="如：文件归档"></div>' +
          '<div class="field"><label>说明</label><input type="text" id="ntDesc" placeholder="一句话说明用途"></div>' +
          '<div class="field"><label>分组</label><input type="text" id="ntGroup" value="其他工具"></div>' +
          '<div class="field"><label>图标</label><input type="text" id="ntIcon" value="🔧" maxlength="4"></div>' +
          '<button class="btn primary" id="ntSave" style="width:100%">保存工具</button>' +
          '<div class="hint">说明：真正的功能需要先把页面文件放进工作台 modules 目录，这里登记入口。纯占位卡片请谨慎添加。</div>';
        $('#ntSave').onclick = function () {
          var n = $('#ntName').value.trim(); if (!n) { toast('请填名称'); return; }
          cfg.tools.push({ id: 'tool_' + uid(), name: n, cat: '自定义', desc: $('#ntDesc').value.trim(), icon: $('#ntIcon').value.trim() || '🔧', color: '#64748b', type: 'module', path: '', group: $('#ntGroup').value.trim() || '其他工具', show: true, pinned: false });
          save(); renderTab('tools'); renderNav('home'); toast('已添加（需补入口文件）');
        };
      };
    } else if (tab === 'data') {
      b.innerHTML = '<div class="field"><label>备份与迁移</label>' +
        '<div class="drow"><button class="btn" id="expCfg">导出配置</button><button class="btn" id="impCfg">导入配置</button></div>' +
        '<input type="file" id="impFile" accept=".json" hidden></div>' +
        '<div class="field"><label>危险操作</label><button class="btn danger" id="resetCfg" style="width:100%">恢复出厂设置</button></div>' +
        '<div class="hint">导出的 JSON 含你的主题、工具、待办、便签、网址设置，换电脑导入即可还原。加班统计与排座各自的数据在对应功能里导出，不在这里。</div>';
      $('#expCfg').onclick = function () {
        var blob = new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' });
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
        a.download = '统侨科工作台配置_' + new Date().toISOString().slice(0, 10) + '.json'; a.click();
        toast('配置已导出');
      };
      $('#impCfg').onclick = function () { $('#impFile').click(); };
      $('#impFile').onchange = function () {
        var f = this.files[0]; if (!f) return;
        var r = new FileReader();
        r.onload = function () {
          try {
            var obj = JSON.parse(r.result);
            Object.keys(DEFAULT_CFG).forEach(function (k) { if (obj[k] === undefined) obj[k] = DEFAULT_CFG[k]; });
            cfg = obj; save(); applyTheme(); route('home'); closeDrawer(); toast('配置已导入');
          } catch (e) { toast('文件格式不对'); }
        };
        r.readAsText(f);
      };
      $('#resetCfg').onclick = function () {
        if (!confirm('确定恢复出厂设置？你的主题、待办、便签、网址设置会被清空，且不可撤销。')) return;
        cfg = JSON.parse(JSON.stringify(DEFAULT_CFG)); save(); applyTheme(); route('home'); closeDrawer(); toast('已恢复默认');
      };
    }
  }

  // ---------- 启动 ----------
  applyTheme();
  renderNav('home');
  route('home');
  $('#btnTheme').onclick = function () { openDrawer('theme'); };
  $('#btnCustom').onclick = function () { openDrawer('basic'); };
})();
