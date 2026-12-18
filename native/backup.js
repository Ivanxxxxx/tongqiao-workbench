/* 统侨科工作台 · 网站备份 v10
 * 一键把「整个应用」打包：勾选模块 → 拉取代码文件 + 本机数据 + 云端快照 → 下载 ZIP。
 * 不再做单独的配置导出/导入。备份包内含恢复说明。
 */
(function () {
  'use strict';

  // 代码清单：每次新增文件必须同步登记，否则备份会漏
  var CODE = {
    core: ['index.html', 'styles.css', 'app.js', 'cloud.js', 'migrate.html', 'favicon.ico',
      'vendor/workbuddy-cloud-sdk.js', 'vendor/jszip.min.js', 'native/backup.js'],
    overtime: ['native/overtime.js',
      'vendor/overtime/exceljs.min.js', 'vendor/overtime/template.js', 'vendor/overtime/xlsx.full.min.js', 'vendor/overtime/xlsx.js',
      'modules/overtime/index.html', 'modules/overtime/app.js', 'modules/overtime/xlsx.js',
      'modules/overtime/vendor/exceljs.min.js', 'modules/overtime/vendor/template.js', 'modules/overtime/vendor/xlsx.full.min.js'],
    seating: ['modules/seating/index.html', 'modules/seating/doc-text.js',
      'modules/seating/assets/jszip.min-CagBoWtM.js', 'modules/seating/assets/purify.es-DTc5tPJo.js',
      'modules/seating/assets/index-DzGZTwiA.css', 'modules/seating/assets/xlsx-Byz4pbRB.js',
      'modules/seating/assets/index.es-DrayDiF1.js', 'modules/seating/assets/index-CswYYwQg.js',
      'modules/seating/assets/html2canvas.esm-C4tBoHcR.js', 'modules/seating/assets/jspdf.es.min-D185cygR.js'],
    pdf: ['native/pdf.js',
      'vendor/pdf/pdf.min.js', 'vendor/pdf/pdf.worker.min.js', 'vendor/pdf/jspdf.umd.min.js',
      'vendor/pdf/docx.umd.js', 'vendor/pdf/mammoth.browser.min.js', 'vendor/pdf/pptxgen.bundle.js', 'vendor/pdf/html2canvas.min.js'],
    famfin: ['native/famfin-core.js', 'native/famfin.js']
  };
  var DATA = {
    config: [
      { label: '工作台配置（主题/待办/便签/网址/通讯录）', key: 'tq_workbench_cfg_v1', file: '工作台配置.json' },
      { label: '同步水位', key: 'tq_sync_ts', prefix: true, file: '同步水位.json' }
    ],
    overtime: [
      { label: '加班记录（徐梦华）', key: 'tq_entries_%E5%BE%90%E6%A2%A6%E5%8D%8E', file: '加班记录_徐梦华.json' },
      { label: '加班设置（徐梦华）', key: 'tq_settings_%E5%BE%90%E6%A2%A6%E5%8D%8E', file: '加班设置_徐梦华.json' }
    ],
    seating: [
      { label: '宴席排座方案', key: 'banquet-seating-project-v1', file: '宴席排座方案.json' }
    ],
    famfin: [
      { label: '家庭账本数据（账户/流水/预算/周期）', key: 'tq_famfin_v1', file: '家庭账本数据.json' }
    ]
  };
  var ITEMS = [
    { id: 'core', name: '工作台主体', desc: '页面、样式、核心程序、云服务连接与搬家页', on: true },
    { id: 'config', name: '个人配置', desc: '主题、待办、便签、网址、通讯录', on: true },
    { id: 'overtime', name: '加班统计', desc: '程序 + 加班记录与设置', on: true },
    { id: 'seating', name: '宴席排座', desc: '程序 + 排座方案', on: true },
    { id: 'pdf', name: '格式转换工具', desc: 'PDF ⇄ Word / PPT / 图片 的全部程序', on: true },
    { id: 'famfin', name: '家庭账本', desc: '程序 + 账户/流水/预算/周期数据', on: true },
    { id: 'cloud', name: '云端数据快照', desc: '云数据库当前的三份数据（需在云端域名）', on: false }
  ];
  var root = null, ctx = null, busy = false;

  function $(s) { return root.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(root.querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function stamp() {
    var d = new Date();
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes());
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function render(container, context) {
    root = container; ctx = context || {}; busy = false;
    root.innerHTML =
      '<div class="bk-hero"><div><div class="ot-kicker">数据管理</div><h2>网站备份</h2>' +
      '<p>把整个工作台打包成一个 ZIP：代码、工具、个人数据和云端快照都能选。换电脑、换域名、重装浏览器，靠它一键还原。</p></div>' +
      '<div class="cv-badge">整站备份</div></div>' +
      '<div class="bk-card"><div class="ot-head"><h3>选择要备份的内容</h3><span class="ot-sub">默认全选，云端快照按需勾选</span></div>' +
      '<div class="bk-list">' + ITEMS.map(function (it, i) {
        return '<label class="bk-item"><input type="checkbox" data-bk="' + it.id + '"' + (it.on ? ' checked' : '') + '>' +
          '<span class="bk-ico">' + ['主', '配', '加', '席', '转', '账', '云'][i] + '</span>' +
          '<span class="bk-body"><b>' + it.name + '</b><i>' + it.desc + '</i></span></label>';
      }).join('') + '</div>' +
      '<div class="ot-actions"><button class="ot-btn primary" id="bkGo">生成备份包</button><span class="bk-tip" id="bkTip"></span></div>' +
      '<div class="cv-progress"><div class="cv-bar" id="bkBar"></div></div>' +
      '<div class="bk-status" id="bkStatus">勾选后点「生成备份包」，文件会在本机直接下载。</div></div>' +
      '<div class="bk-card"><div class="ot-head"><h3>备份包含什么</h3></div>' +
      '<div class="bk-note">每个备份包里有一个 <b>备份说明.txt</b>，写明还原步骤：<br>' +
      '· <b>代码</b>：解压后按原目录覆盖到工作台文件夹，重新发布即可；<br>' +
      '· <b>数据</b>：data 目录里的 JSON 就是你的配置与各工具数据，换设备时用搬家页导入。<br>' +
      '整个过程不依赖服务器，备份文件只在你自己的电脑上。</div></div>' +
      '<div class="bk-card"><div class="ot-head"><h3>危险操作</h3></div>' +
      '<button class="ot-btn danger" id="bkReset">恢复出厂设置</button>' +
      '<div class="bk-note">清空本机的主题、待办、便签、网址与通讯录。请先做好备份。</div></div>';

    $('#bkGo').onclick = run;
    $('#bkReset').onclick = function () {
      if (ctx.onReset) ctx.onReset();
    };
  }

  function selected() {
    return $$('[data-bk]:checked').map(function (c) { return c.getAttribute('data-bk'); });
  }
  function say(msg) { var s = $('#bkStatus'); if (s) s.textContent = msg; }
  function bar(p) { var b = $('#bkBar'); if (b) b.style.width = Math.max(0, Math.min(100, p)) + '%'; }

  function fetchFile(path) {
    return fetch(path, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(path + ' (' + r.status + ')');
      return r.blob();
    });
  }
  function localValue(key, prefix) {
    var out = {};
    if (prefix) {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(key) === 0) out[k] = safeParse(localStorage.getItem(k));
      }
    } else out[key] = safeParse(localStorage.getItem(key));
    return out;
  }
  function safeParse(s) { try { return JSON.parse(s); } catch (e) { return s; } }

  function run() {
    if (busy) return;
    var sel = selected();
    if (!sel.length) { (ctx.toast || function () {})('至少勾选一项'); return; }
    busy = true; $('#bkGo').disabled = true; bar(3); say('正在收集文件…');
    var JSZ = window.JSZip;
    if (!JSZ) { say('打包组件未加载，请刷新页面重试'); busy = false; $('#bkGo').disabled = false; return; }
    var zip = new JSZ(), base = '统侨科工作台备份_' + stamp();
    var tasks = [], totalFiles = 0, doneFiles = 0;

    // 代码文件
    var paths = [];
    Object.keys(CODE).forEach(function (k) { if (sel.indexOf(k) >= 0) paths = paths.concat(CODE[k]); });
    paths.forEach(function (p) {
      tasks.push(fetchFile(p).then(function (blob) {
        zip.folder(base).folder('code').file(p, blob);
        doneFiles++; bar(5 + Math.round(doneFiles / Math.max(1, totalFiles) * 60)); say('正在打包代码：' + p);
      }).catch(function (e) { say('跳过 ' + p + '：' + e.message); }));
    });
    totalFiles += paths.length;

    // 本机数据
    var dataJobs = [];
    Object.keys(DATA).forEach(function (group) {
      if (sel.indexOf(group) < 0) return;
      DATA[group].forEach(function (d) {
        dataJobs.push({ group: group, d: d });
      });
    });
    dataJobs.forEach(function (j) {
      var val = localValue(j.d.key, j.d.prefix);
      zip.folder(base).folder('data').file(j.d.file, JSON.stringify(val, null, 2));
      totalFiles++; doneFiles++;
    });

    // 云端快照
    var cloudJobs = [];
    if (sel.indexOf('cloud') >= 0 && window.TQCloud && window.TQCloud.enabled()) {
      cloudJobs = ['cfg', 'overtime', 'seating'];
      cloudJobs.forEach(function (slot) {
        tasks.push(window.TQCloud.get(slot).then(function (r) {
          zip.folder(base).folder('cloud').file(slot + '.json', JSON.stringify(r || { data: null, ts: 0 }, null, 2));
          doneFiles++; bar(5 + Math.round(doneFiles / Math.max(1, totalFiles) * 60)); say('正在导出云端快照：' + slot);
        }));
      });
      totalFiles += cloudJobs.length;
    }

    // 说明文件
    var info = [
      '统侨科工作台 · 网站备份',
      '备份时间：' + new Date().toLocaleString('zh-CN'),
      '包含模块：' + sel.join('、'),
      '代码文件：' + paths.length + ' 个',
      '云端快照：' + (cloudJobs.length ? cloudJobs.join('、') : '未勾选'),
      '',
      '【怎么还原】',
      '1. 代码：把 code 目录里的文件按相对路径覆盖到工作台源码目录，重新发布。',
      '2. 数据：打开工作台的搬家页（migrate.html），把 data 目录里对应的 JSON 内容粘贴导入；',
      '   或在浏览器开发者工具里把 JSON 值写回同名 localStorage key。',
      '3. 云端快照：仅作留存参考，恢复以本机数据为准。',
      '',
      '本备份文件包含个人数据，请妥善保管，不要发到公开渠道。'
    ].join('\r\n');
    zip.folder(base).file('备份说明.txt', info);

    // 关键：等所有代码文件与云端快照都写入 ZIP 后再压缩，否则会打出空包
    say('正在压缩，请稍候…'); bar(70);
    return Promise.all(tasks).then(function () {
      return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    }).then(function (blob) {
      var a = document.createElement('a'), url = URL.createObjectURL(blob);
      a.href = url; a.download = base + '.zip'; document.body.appendChild(a); a.click();
      setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1500);
      bar(100);
      say('备份完成：' + base + '.zip（' + (blob.size / 1024 / 1024).toFixed(2) + ' MB），已开始下载');
      (ctx.toast || function () {})('备份已生成');
    }).catch(function (e) {
      say('备份失败：' + (e && e.message ? e.message : e));
    }).then(function () { busy = false; $('#bkGo').disabled = false; });
  }

  window.TQBackup = { render: render };
})();
