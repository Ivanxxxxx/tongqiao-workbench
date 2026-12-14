/* 统侨科工作台 · 提示词库 v48
 * 全网搜集的公文写作 / 润色 / 去AI味 / 小红书提示词，按用途分类。
 * 支持：分类浏览、搜索、一键代入、新增/编辑/删除自定义提示词（本机持久化）；
 *       上传文件做参考（复用公文参考库 TQGovRef），输入内容原样作为模型输入；
 *       云端免填 Token（服务端兜底），结果可复制 / 下载 .md。
 */
(function () {
  'use strict';
  var root = null, toast = null, busy = false;
  var CUSTOM_KEY = 'tq_prompts_custom';
  var PICK_KEY = 'tq_promptlib_picked';
  var TOKEN_KEY = 'tq_ms_token';
  var MODELS = ['Qwen/Qwen3.8-Flash-Next', 'Qwen/Qwen4-35B-A3B', 'ZhipuAI/GLM-5.2', 'deepseek-ai/DeepSeek-V4.1-Flash'];
  var DATA = window.TQPromptData || { categories: [], items: [] };
  var custom = [], uploads = [], picked = [];
  var cat = '全部', keyword = '', activeId = '', currentText = '', editing = null;

  function $(s) { return root.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(root.querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function status(m) { var s = $('#plStatus'); if (s) s.textContent = m; }
  function loadCustom() { try { var a = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function saveCustom() { try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom)); return true; } catch (e) { return false; } }
  function loadPicked() { try { var a = JSON.parse(localStorage.getItem(PICK_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function savePicked() { try { localStorage.setItem(PICK_KEY, JSON.stringify(picked)); } catch (e) {} }
  function token() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function msApi(p) {
    var sc = '';
    try { sc = new URLSearchParams(location.search).get('sharecode') || ''; } catch (e) {}
    return 'msapi/' + p + (sc ? (p.indexOf('?') >= 0 ? '&' : '?') + 'sharecode=' + encodeURIComponent(sc) : '');
  }

  // ---------- 渲染 ----------
  function render(host, ctx) {
    root = host; toast = (ctx && ctx.toast) || function () {};
    custom = loadCustom();
    uploads = window.TQGovRef ? window.TQGovRef.loadUploads() : [];
    picked = loadPicked();
    root.innerHTML =
      '<div class="cv-hero"><div><div class="ot-kicker">提示词库</div><h2>选一条提示词，直接开工</h2>' +
      '<p>全网整理的公文写作、润色、去AI味、小红书提示词，分好类；可自己新增，可上传文件让 AI 照着参考。</p></div>' +
      '<div class="cv-badge" id="plCount">' + all().length + ' 条</div></div>' +

      '<div class="pl-wrap">' +
        '<aside class="pl-side">' +
          '<div class="pl-side-h"><b>提示词</b><button class="ot-btn ghost pl-add" id="plAdd">＋ 新增</button></div>' +
          '<div class="pl-cats" id="plCats"></div>' +
          '<div class="gd-bar"><input id="plSearch" placeholder="搜提示词，如：润色 / 请示 / 去AI味" /></div>' +
          '<div class="wg-mini" id="plListStat"></div>' +
          '<div class="pl-list" id="plList"></div>' +
          '<div class="pl-form" id="plForm" hidden>' +
            '<div class="pl-form-h"><b id="plFormTitle">新增提示词</b><button class="ot-btn ghost" id="plFormCancel">取消</button></div>' +
            '<label class="wg-field"><span>名称</span><input id="plFName" placeholder="如：半年工作总结润色" /></label>' +
            '<label class="wg-field"><span>分类</span><input id="plFCat" list="plCatList" placeholder="如：润色修改" />' +
              '<datalist id="plCatList">' + DATA.categories.slice(1).map(function (c) { return '<option value="' + esc(c) + '"></option>'; }).join('') + '</datalist></label>' +
            '<label class="wg-field"><span>说明</span><input id="plFDesc" placeholder="一句话说明用途" /></label>' +
            '<label class="wg-field"><span>提示词全文</span><textarea id="plFText" rows="7" placeholder="粘贴或编写完整提示词，【】内为替换项"></textarea></label>' +
            '<button class="ot-btn primary" id="plFSave">保存提示词</button>' +
          '</div>' +
        '</aside>' +

        '<section class="pl-main">' +
          '<div class="wg-step"><span class="wg-stepn">1</span><b>提示词</b><span class="wg-tip">选中后可修改，改的只是本次使用，不会覆盖库里的原文</span></div>' +
          '<div class="pl-prompt-box">' +
            '<div class="pl-prompt-head"><b id="plSelTitle">未选择提示词</b><span class="wg-mini" id="plSelMeta"></span></div>' +
            '<textarea id="plPrompt" rows="9" placeholder="从左侧选一条提示词，或在这里自己写"></textarea>' +
          '</div>' +

          '<div class="wg-step"><span class="wg-stepn">2</span><b>上传参考文件（可选）</b><span class="wg-tip">勾选后生成时检索相关段落注入，文件只存本机</span></div>' +
          '<div class="gd-upload" id="plUploadBox">' +
            '<label class="ot-btn ghost gd-uplabel">＋ 上传参考文件' +
              '<input type="file" id="plFiles" multiple accept=".doc,.docx,.pdf,.txt,.md,.markdown,.csv,.json" hidden /></label>' +
            '<span class="wg-mini">docx / pdf / txt / md，单个≤8MB；与公文写作共用文件库</span>' +
          '</div>' +
          '<div class="gd-picked" id="plPicked"></div>' +
          '<div class="pl-refs" id="plRefs"></div>' +

          '<div class="wg-step"><span class="wg-stepn">3</span><b>输入内容</b><span class="wg-tip">原样作为模型输入，不会改写你的措辞</span></div>' +
          '<textarea id="plInput" rows="6" placeholder="写清楚你的材料、素材、要求。上传了参考文件时，这里写要写什么即可"></textarea>' +

          '<div class="wg-step"><span class="wg-stepn">4</span><b>生成</b></div>' +
          '<div class="wg-genbar">' +
            '<label class="cv-opt"><span>模型</span><select id="plModel">' + MODELS.map(function (m) { return '<option value="' + m + '">' + m + '</option>'; }).join('') + '</select></label>' +
            '<button class="ot-btn primary" id="plGo">开始生成</button>' +
            '<button class="ot-btn ghost" id="plClear">清空输入</button>' +
          '</div>' +
          '<div class="pl-out" id="plOut"><div class="wg-out-empty">生成结果会显示在这里。</div></div>' +
          '<div class="wg-actions" id="plActions" hidden>' +
            '<button class="ot-btn ghost" id="plCopy">复制结果</button>' +
            '<button class="ot-btn ghost" id="plSaveMd">下载 .md</button>' +
            '<span class="wg-mini" id="plWords"></span>' +
          '</div>' +
          '<div class="ai-status" id="plStatus"></div>' +
        '</section>' +
      '</div>';

    $('#plAdd').onclick = openNew;
    $('#plFormCancel').onclick = closeForm;
    $('#plFSave').onclick = saveForm;
    $('#plSearch').oninput = function () { keyword = this.value.trim(); drawList(); };
    $('#plFiles').onchange = onFiles;
    $('#plGo').onclick = generate;
    $('#plClear').onclick = clearInput;
    $('#plCopy').onclick = function () { copyText(currentText); toast('结果已复制'); };
    $('#plSaveMd').onclick = saveMd;

    drawCats(); drawList(); drawPicked(); drawRefs();
    status('已加载 ' + all().length + ' 条提示词' + (custom.length ? '（含自定义 ' + custom.length + ' 条）' : ''));
  }

  function all() { return custom.concat(DATA.items || []); }
  function find(id) { return all().filter(function (x) { return x.id === id; })[0]; }

  function drawCats() {
    var extra = [];
    custom.forEach(function (x) { if (x.cat && DATA.categories.indexOf(x.cat) < 0 && extra.indexOf(x.cat) < 0) extra.push(x.cat); });
    var cs = ['全部'].concat(DATA.categories.slice(1)).concat(extra);
    if (cs.indexOf(cat) < 0) cat = '全部';
    $('#plCats').innerHTML = cs.map(function (c) {
      return '<button class="gd-chip pl-cat' + (cat === c ? ' on' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');
    $$('#plCats .pl-cat').forEach(function (b) {
      b.onclick = function () { cat = b.getAttribute('data-cat'); drawCats(); drawList(); };
    });
  }

  function visible() {
    // 有搜索词时跨分类全文搜；没搜索词时才按分类筛选
    return all().filter(function (x) {
      if (keyword) {
        var k = keyword.toLowerCase();
        return ((x.title || '') + ' ' + (x.desc || '') + ' ' + (x.cat || '') + ' ' + (x.text || '')).toLowerCase().indexOf(k) >= 0;
      }
      return cat === '全部' || x.cat === cat;
    });
  }
  function drawList() {
    var vs = visible();
    $('#plListStat').textContent = '共 ' + vs.length + ' 条' + (custom.length ? ' · 自定义 ' + custom.length : '');
    $('#plList').innerHTML = vs.map(function (x) {
      var mine = x.id.indexOf('my-') === 0;
      return '<div class="pl-item' + (activeId === x.id ? ' on' : '') + '" data-id="' + esc(x.id) + '">' +
        '<button class="pl-item-main"><b>' + esc(x.title) + '</b><i>' + esc(x.cat || '未分类') + '</i><span>' + esc(x.desc || (x.text || '').slice(0, 60)) + '</span></button>' +
        (mine ? '<span class="pl-item-op"><button data-edit="' + esc(x.id) + '" title="编辑">改</button><button data-del="' + esc(x.id) + '" title="删除">×</button></span>' : '') +
        '</div>';
    }).join('') || '<div class="gd-empty">没有匹配的提示词</div>';
    $$('#plList .pl-item-main').forEach(function (b) {
      b.onclick = function () { selectPrompt(b.parentNode.getAttribute('data-id')); };
    });
    $$('#plList [data-edit]').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); openEdit(b.getAttribute('data-edit')); }; });
    $$('#plList [data-del]').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var id = b.getAttribute('data-del');
        if (!confirm('删除这条自定义提示词？')) return;
        custom = custom.filter(function (x) { return x.id !== id; });
        saveCustom();
        if (activeId === id) { activeId = ''; $('#plPrompt').value = ''; $('#plSelTitle').textContent = '未选择提示词'; $('#plSelMeta').textContent = ''; }
        drawCats(); drawList(); toast('已删除');
      };
    });
  }

  function selectPrompt(id) {
    var p = find(id); if (!p) return;
    activeId = id;
    editing = null;
    $('#plPrompt').value = p.text || '';
    $('#plSelTitle').textContent = p.title;
    $('#plSelMeta').textContent = (p.cat || '未分类') + (p.src ? ' · ' + p.src : '') + ' · ' + (p.text || '').length + ' 字';
    drawList();
    status('已选中《' + p.title + '》');
  }

  // ---------- 自定义提示词 ----------
  function openNew() {
    editing = null;
    $('#plFormTitle').textContent = '新增提示词';
    $('#plFName').value = ''; $('#plFCat').value = cat === '全部' ? '' : cat;
    $('#plFDesc').value = ''; $('#plFText').value = '';
    $('#plForm').hidden = false;
    $('#plFName').focus();
  }
  function openEdit(id) {
    var p = custom.filter(function (x) { return x.id === id; })[0]; if (!p) return;
    editing = id;
    $('#plFormTitle').textContent = '编辑提示词';
    $('#plFName').value = p.title || ''; $('#plFCat').value = p.cat || '';
    $('#plFDesc').value = p.desc || ''; $('#plFText').value = p.text || '';
    $('#plForm').hidden = false;
    $('#plFName').focus();
  }
  function closeForm() { $('#plForm').hidden = true; editing = null; }
  function saveForm() {
    var name = $('#plFName').value.trim(), text = $('#plFText').value.trim();
    if (!name) { toast('请填写名称'); return; }
    if (!text) { toast('请填写提示词全文'); return; }
    var rec = {
      id: editing || ('my-' + Date.now().toString(36)),
      title: name, cat: $('#plFCat').value.trim() || '自定义',
      desc: $('#plFDesc').value.trim(), text: text, at: Date.now()
    };
    if (editing) {
      custom = custom.map(function (x) { return x.id === editing ? rec : x; });
    } else {
      custom.unshift(rec);
    }
    if (!saveCustom()) { toast('本机存储已满，未能保存'); return; }
    closeForm(); drawCats();
    cat = rec.cat; drawCats(); drawList();
    selectPrompt(rec.id);
    toast(editing ? '已更新提示词' : '已新增提示词');
    status('已保存到本机：' + rec.title);
  }

  // ---------- 参考文件 ----------
  function onFiles(e) {
    var files = e.target.files; if (!files || !files.length) return;
    if (!window.TQGovRef) { toast('参考库未加载'); return; }
    status('正在解析 ' + files.length + ' 个文件…');
    window.TQGovRef.addFiles(files).then(function (recs) {
      e.target.value = '';
      uploads = window.TQGovRef.loadUploads();
      recs.forEach(function (r) { if (picked.indexOf(r.path) < 0) picked.push(r.path); });
      savePicked(); drawPicked(); drawRefs();
      toast('已加入 ' + recs.length + ' 份参考文件');
      status('已加入 ' + recs.length + ' 份参考文件');
    }).catch(function (err) { e.target.value = ''; toast(err.message); status('解析失败：' + err.message); });
  }
  function drawRefs() {
    var host = $('#plRefs'); if (!host) return;
    if (!uploads.length) { host.innerHTML = '<div class="wg-mini">还没有上传参考文件。上传后勾选，生成时会自动挑相关段落。</div>'; return; }
    host.innerHTML = uploads.map(function (x) {
      var on = picked.indexOf(x.path) >= 0;
      return '<label class="gd-chip pl-ref' + (on ? ' on' : '') + '"><input type="checkbox" data-ref="' + esc(x.path) + '"' + (on ? ' checked' : '') + ' /> ' + esc(x.title) + '</label>';
    }).join('');
    $$('#plRefs [data-ref]').forEach(function (cb) {
      cb.onchange = function () {
        var p = cb.getAttribute('data-ref');
        picked = picked.filter(function (x) { return x !== p; });
        if (cb.checked) picked.push(p);
        savePicked(); drawPicked(); drawRefs();
      };
    });
  }
  function drawPicked() {
    var host = $('#plPicked'); if (!host) return;
    if (!picked.length) { host.innerHTML = ''; return; }
    var map = {}; uploads.forEach(function (x) { map[x.path] = x; });
    host.innerHTML = picked.map(function (p) {
      var it = map[p]; if (!it) return '';
      return '<span class="gd-chip">' + esc(it.title) + '</span>';
    }).join('');
  }
  function pickedDocs() {
    var map = {}; uploads.forEach(function (x) { map[x.path] = x; });
    return picked.map(function (p) { return map[p]; }).filter(Boolean);
  }

  // ---------- 生成 ----------
  function buildSystem() {
    var prompt = ($('#plPrompt').value || '').trim();
    var docs = pickedDocs();
    var input = ($('#plInput').value || '').trim();
    if (docs.length && window.TQGovRef) {
      var ctx = window.TQGovRef.buildContext(docs, input + ' ' + (find(activeId) ? find(activeId).title : ''), '', window.TQGovRef.CHAR_BUDGET);
      if (ctx) prompt += '\n\n【参考资料库】以下是用户勾选的参考材料中与本次任务相关的段落。可作为事实、数据与表述依据，但不得编造未给出的内容，也不要整段照抄。\n' + ctx;
    }
    return prompt;
  }
  function generate() {
    if (busy) { toast('正在生成，请稍候'); return; }
    var prompt = ($('#plPrompt').value || '').trim();
    var input = $('#plInput').value;
    if (!prompt) { toast('请先选择或填写提示词'); return; }
    if (!input.trim() && !picked.length) { toast('请输入内容，或上传并勾选参考文件'); return; }
    var model = $('#plModel').value, tk = token();
    busy = true; $('#plGo').disabled = true;
    $('#plOut').innerHTML = '<div class="wg-out-empty">正在生成，请稍候…</div>';
    status(picked.length ? '正在检索 ' + picked.length + ' 份参考文件…' : '正在用 ' + model + ' 生成…');

    var messages = [{ role: 'system', content: buildSystem() }, { role: 'user', content: input }];
    var url = 'https://api-inference.modelscope.cn/v1/chat/completions';
    var headers = { 'Content-Type': 'application/json' };
    if (tk) headers.Authorization = 'Bearer ' + tk;
    else url = msApi('v1/chat/completions');

    fetch(url, {
      method: 'POST', headers: headers,
      body: JSON.stringify({ model: model, messages: messages, stream: false, temperature: 0.5 })
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error('HTTP ' + r.status + ' ' + String(t).slice(0, 120)); });
      return r.json();
    }).then(function (d) {
      var text = d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
      if (!text) throw new Error('模型未返回内容');
      currentText = text;
      $('#plOut').textContent = text;
      $('#plActions').hidden = false;
      $('#plWords').textContent = text.length + ' 字';
      status('生成完成（' + text.length + ' 字）');
    }).catch(function (e) {
      $('#plOut').textContent = '生成失败：' + e.message;
      status('生成失败：' + e.message);
    }).then(function () { busy = false; $('#plGo').disabled = false; });
  }
  function clearInput() {
    if (busy) return;
    $('#plInput').value = '';
    $('#plOut').innerHTML = '<div class="wg-out-empty">生成结果会显示在这里。</div>';
    $('#plActions').hidden = true; currentText = '';
    status('已清空输入');
  }
  function copyText(t) {
    if (!t) { toast('还没有结果'); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t);
    var ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }
  function saveMd() {
    if (!currentText) { toast('还没有结果'); return; }
    var name = (activeId ? find(activeId).title : '提示词结果') + '_' + new Date().toISOString().slice(0, 10) + '.md';
    var blob = new Blob(['\ufeff', '# ' + name.replace(/\.md$/, '') + '\n\n' + currentText], { type: 'text/markdown;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    toast('已下载 .md');
  }

  window.TQNativePromptLib = {
    render: render,
    // 调试入口（回归脚本用）
    _debug: {
      all: all, find: find, loadCustom: loadCustom, buildSystem: buildSystem,
      selectPrompt: selectPrompt, CUSTOM_KEY: CUSTOM_KEY, PICK_KEY: PICK_KEY
    }
  };
})();
