/* 统侨科工作台 · 公文写作 v50（对话式 + 独立拖拽参考文件 + 固定版式）
 * 交互：像和 AI 对话一样，在一个输入框里描述要写什么公文；
 *      参考文件独立成卡片，一次可上传多个 / 拖拽上传，上传即作为写作材料；
 *      左侧保留写作提示词库（分类/搜索/新增/编辑/删除）。
 * 不再有「选文种→填事由/主送机关/正文要点」表单，也不再有内置素材库。
 * system = 公文规范 + GB/T 9704 固定版式 + 选中提示词 + 上传材料检索片段；
 * user   = 用户输入的原文（不改写措辞）。
 * 结果按固定版式预览，可复制 / 导出真 .docx。
 */
(function () {
  'use strict';
  var root = null, toast = null, busy = false, currentText = '';
  var TOKEN_KEY = 'tq_ms_token';
  var CUSTOM_KEY = 'tq_prompts_custom', PICK_KEY = 'tq_promptlib_picked';
  var DATA = window.TQPromptData || { categories: [], items: [] };
  var uploads = [], custom = [], activeId = '';
  var cat = '全部', pKeyword = '', editing = null;

  var TYPES = ['通知', '请示', '报告', '函', '讲话稿', '工作总结', '工作方案', '会议纪要', '通报'];
  var MODELS = ['Qwen/Qwen3.8-Flash-Next', 'Qwen/Qwen4-35B-A3B', 'ZhipuAI/GLM-5.2', 'deepseek-ai/DeepSeek-V4.1-Flash'];

  function $(s) { return root.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(root.querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function status(m) { var s = $('#gdStatus'); if (s) s.textContent = m; }
  function token() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function loadCustom() { try { var a = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function saveCustom() { try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom)); return true; } catch (e) { return false; } }
  function msApi(p) {
    var sc = '';
    try { sc = new URLSearchParams(location.search).get('sharecode') || ''; } catch (e) {}
    var sep = p.indexOf('?') >= 0 ? '&' : '?';
    return 'msapi/' + p + (sc ? sep + 'sharecode=' + encodeURIComponent(sc) : '');
  }

  // ---------- 渲染 ----------
  function render(host, ctx) {
    root = host; toast = (ctx && ctx.toast) || function () {};
    custom = loadCustom();
    root.innerHTML =
      '<div class="cv-hero"><div><div class="ot-kicker">公文写作</div><h2>像聊天一样，说出你要写的公文</h2>' +
      '<p>在右侧输入框描述需求，AI 按 GB/T 9704 固定版式生成全文，可复制、可导出 Word。上传的文件会作为写作材料。</p></div>' +
      '<div class="cv-badge" id="gdCount">' + allPrompts().length + ' 条提示词</div></div>' +

      '<div class="pl-wrap gdv-wrap">' +
        '<aside class="pl-side">' +
          '<div class="pl-side-h"><b>写作提示词</b><button class="ot-btn ghost pl-add" id="plAdd">＋ 新增</button></div>' +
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

        '<section class="pl-main gdv-main">' +
          // 本次写作提示词
          '<div class="gdv-block">' +
            '<div class="gdv-block-h"><b>本次写作提示词</b><span class="wg-mini" id="plSelMeta">可选，选一条当本次风格要求</span></div>' +
            '<div class="pl-prompt-box">' +
              '<div class="pl-prompt-head"><b id="plSelTitle">未选择（按公文规范生成）</b></div>' +
              '<textarea id="plPrompt" rows="3" placeholder="从左侧选一条提示词，或在这里自己写本次写作要求（选中后可修改，只影响本次）"></textarea>' +
            '</div>' +
          '</div>' +

          // 参考文件（独立卡片：多文件 + 拖拽）
          '<div class="gdv-block">' +
            '<div class="gdv-block-h"><b>参考文件（写作材料）</b><span class="wg-mini" id="gdRefStat">未上传</span></div>' +
            '<div class="gdv-drop" id="gdvDrop">' +
              '<div class="gdv-drop-ico">＋</div>' +
              '<div class="gdv-drop-txt">把文件拖到这里，或 <span>点击上传</span></div>' +
              '<div class="gdv-drop-sub">可一次选多个 · docx / pdf / txt / md · 单个≤8MB · 内容自动云同步</div>' +
              '<input type="file" id="gdFiles" multiple accept=".doc,.docx,.pdf,.txt,.md,.markdown,.csv,.json" hidden />' +
            '</div>' +
            '<div class="gd-picked gdv-files" id="gdPicked"></div>' +
          '</div>' +

          // 对话区
          '<div class="gdv-chat" id="wgChat">' +
            '<div class="gdv-empty" id="wgEmpty">' +
              '<div class="gdv-empty-ico">文</div>' +
              '<b>说说你要写什么</b>' +
              '<span>例如：写一份关于开展2026年统战工作调研的通知，主送各科室，要求月底前报送材料</span>' +
            '</div>' +
          '</div>' +

          // 输入区
          '<div class="gdv-compose">' +
            '<textarea id="wgInput" rows="3" placeholder="描述你要写的公文：文种、主题、主送对象、要点、落款等，写得越具体越好…"></textarea>' +
            '<div class="gdv-compose-bar">' +
              '<label class="cv-opt"><span>文种</span><select id="wgType">' + TYPES.map(function (t) { return '<option value="' + t + '">' + t + '</option>'; }).join('') + '</select></label>' +
              '<label class="cv-opt"><span>模型</span><select id="wgModel">' + MODELS.map(function (m) { return '<option value="' + m + '">' + m + '</option>'; }).join('') + '</select></label>' +
              '<button class="ot-btn ghost" id="wgReset">清空</button>' +
              '<button class="ot-btn primary gdv-send" id="wgGo">生成公文</button>' +
            '</div>' +
          '</div>' +

          '<div class="wg-actions" id="wgActions" hidden>' +
            '<button class="ot-btn ghost" id="wgCopy">复制全文</button>' +
            '<button class="ot-btn ghost" id="wgWord">导出 Word</button>' +
            '<span class="wg-mini" id="wgWords"></span>' +
          '</div>' +
          '<div class="ai-status" id="gdStatus"></div>' +
        '</section>' +
      '</div>';

    // 事件绑定
    $('#wgGo').onclick = generate;
    $('#wgInput').onkeydown = function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); generate(); }
    };
    $('#wgReset').onclick = function () {
      if (busy) return;
      $('#wgInput').value = '';
      $('#wgChat').innerHTML = '<div class="gdv-empty" id="wgEmpty"><div class="gdv-empty-ico">文</div><b>说说你要写什么</b><span>例如：写一份关于开展2026年统战工作调研的通知，主送各科室，要求月底前报送材料</span></div>';
      currentText = ''; $('#wgActions').hidden = true; status('已清空');
    };
    $('#wgCopy').onclick = function () { copyText(currentText); toast('全文已复制'); };
    $('#wgWord').onclick = exportWord;
    $('#gdFiles').onchange = onFiles;
    bindDrop();
    $('#plAdd').onclick = openNew;
    $('#plFormCancel').onclick = closeForm;
    $('#plFSave').onclick = saveForm;
    $('#plSearch').oninput = function () { pKeyword = this.value.trim(); drawPromptList(); };

    drawCats(); drawPromptList(); drawFiles();
    uploads = window.TQGovRef ? window.TQGovRef.loadUploads() : [];
    drawFiles();
    status('已加载 ' + allPrompts().length + ' 条提示词 · ' + (uploads.length ? '已带 ' + uploads.length + ' 份写作材料' : '可上传参考文件作材料'));
  }

  // 拖拽上传
  function bindDrop() {
    var box = $('#gdvDrop'); if (!box) return;
    box.addEventListener('click', function () { $('#gdFiles').click(); });
    ['dragenter', 'dragover'].forEach(function (ev) {
      box.addEventListener(ev, function (e) { e.preventDefault(); e.stopPropagation(); box.classList.add('over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      box.addEventListener(ev, function (e) { e.preventDefault(); e.stopPropagation(); box.classList.remove('over'); });
    });
    box.addEventListener('drop', function (e) {
      var f = e.dataTransfer && e.dataTransfer.files;
      if (f && f.length) onFiles({ target: { files: f, value: '' } });
    });
  }
  function onFiles(e) {
    var files = e.target.files; if (!files || !files.length) return;
    if (!window.TQGovRef) { toast('参考库未加载'); return; }
    status('正在解析 ' + files.length + ' 个文件…');
    window.TQGovRef.addFiles(files).then(function (recs) {
      if (e.target) e.target.value = '';
      uploads = window.TQGovRef.loadUploads();
      drawFiles();
      toast('已加入 ' + recs.length + ' 份写作材料');
      status('已上传 ' + uploads.length + ' 份写作材料，生成时会检索其中相关内容');
    }).catch(function (err) {
      if (e.target) e.target.value = '';
      toast(err.message); status('解析失败：' + err.message);
    });
  }
  function drawFiles() {
    var host = $('#gdPicked'); if (!host) return;
    if (!$('#gdRefStat')) return;
    $('#gdRefStat').textContent = uploads.length ? ('已上传 ' + uploads.length + ' 份') : '未上传';
    if (!uploads.length) {
      host.innerHTML = '<span class="wg-mini">上传的文件会自动作为本次及后续写作的材料，可随时删除</span>';
      return;
    }
    host.innerHTML = uploads.map(function (x) {
      return '<span class="gd-chip gdv-file">' + esc(x.title) + '<b data-rm="' + esc(x.path) + '" title="移除">×</b></span>';
    }).join('');
    $$('#gdPicked b[data-rm]').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var p = b.getAttribute('data-rm');
        if (window.TQGovRef) uploads = window.TQGovRef.removeUpload(p);
        drawFiles();
        toast('已移除');
      };
    });
  }

  // ---------- 提示词库 ----------
  function allPrompts() { return custom.concat(DATA.items || []); }
  function findPrompt(id) { return allPrompts().filter(function (x) { return x.id === id; })[0]; }
  function visiblePrompts() {
    if (pKeyword) {
      var k = pKeyword.toLowerCase();
      return allPrompts().filter(function (x) {
        return ((x.title || '') + ' ' + (x.desc || '') + ' ' + (x.cat || '') + ' ' + (x.text || '')).toLowerCase().indexOf(k) >= 0;
      });
    }
    return allPrompts().filter(function (x) { return cat === '全部' || x.cat === cat; });
  }
  function drawCats() {
    var extra = [];
    custom.forEach(function (x) { if (x.cat && DATA.categories.indexOf(x.cat) < 0 && extra.indexOf(x.cat) < 0) extra.push(x.cat); });
    var cs = ['全部'].concat(DATA.categories.slice(1)).concat(extra);
    if (cs.indexOf(cat) < 0) cat = '全部';
    $('#plCats').innerHTML = cs.map(function (c) {
      return '<button class="gd-chip pl-cat' + (cat === c ? ' on' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');
    $$('#plCats .pl-cat').forEach(function (b) {
      b.onclick = function () { cat = b.getAttribute('data-cat'); drawCats(); drawPromptList(); };
    });
  }
  function drawPromptList() {
    var vs = visiblePrompts();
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
        if (activeId === id) clearPromptSelection();
        drawCats(); drawPromptList(); toast('已删除');
      };
    });
  }
  function clearPromptSelection() {
    activeId = '';
    $('#plPrompt').value = '';
    $('#plSelTitle').textContent = '未选择（按公文规范生成）';
    $('#plSelMeta').textContent = '可选，选一条当本次风格要求';
  }
  function selectPrompt(id) {
    var p = findPrompt(id); if (!p) return;
    activeId = id;
    $('#plPrompt').value = p.text || '';
    $('#plSelTitle').textContent = p.title;
    $('#plSelMeta').textContent = (p.cat || '未分类') + (p.src ? ' · ' + p.src : '') + ' · ' + (p.text || '').length + ' 字';
    drawPromptList();
    status('已选《' + p.title + '》作为本次写作提示词');
  }
  function openNew() {
    editing = null;
    $('#plFormTitle').textContent = '新增提示词';
    $('#plFName').value = ''; $('#plFCat').value = cat === '全部' ? '' : cat;
    $('#plFDesc').value = ''; $('#plFText').value = '';
    $('#plForm').hidden = false; $('#plFName').focus();
  }
  function openEdit(id) {
    var p = custom.filter(function (x) { return x.id === id; })[0]; if (!p) return;
    editing = id;
    $('#plFormTitle').textContent = '编辑提示词';
    $('#plFName').value = p.title || ''; $('#plFCat').value = p.cat || '';
    $('#plFDesc').value = p.desc || ''; $('#plFText').value = p.text || '';
    $('#plForm').hidden = false; $('#plFName').focus();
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
    if (editing) custom = custom.map(function (x) { return x.id === editing ? rec : x; });
    else custom.unshift(rec);
    if (!saveCustom()) { toast('本机存储已满，未能保存'); return; }
    closeForm(); cat = rec.cat; pKeyword = ''; $('#plSearch').value = '';
    drawCats(); drawPromptList(); selectPrompt(rec.id);
    toast(editing ? '已更新提示词' : '已新增提示词');
  }

  // ---------- 生成 ----------
  function systemPrompt(type, question) {
    var fmt = window.TQGovFmt && window.TQGovFmt.SPEC ? window.TQGovFmt.SPEC : '';
    var base = '你是党政机关公文写作助手。请按 GB/T 9704-2012 与《党政机关公文处理工作条例》撰写一份《' + type + '》。' +
      '语言庄重严谨，避免口语和空泛套话；正文结构清晰、可直接套用；不要编造具体数据，凡用户未给出的数字与名称用规范占位（如 XXXX）并保留。' +
      (fmt ? '\n' + fmt : '');
    if (type === '请示') base += '结尾用“妥否，请批复”。';
    else if (type === '报告') base += '结尾用“以上报告，请审阅”。';
    else if (type === '通知') base += '结尾用“特此通知”。';
    else if (type === '函') base += '结尾用“特此函复”或“盼予函复”。';
    var up = ($('#plPrompt').value || '').trim();
    if (up) base += '\n\n【本次写作提示词】以下是用户为本次写作指定的风格与要求，请在遵守公文规范的前提下贯彻：\n' + up;
    // 上传的写作材料：按本次需求检索相关片段注入（全部上传文件默认参与）
    if (uploads.length && window.TQGovRef) {
      var ctx = window.TQGovRef.buildContext(uploads, question + ' ' + up, type, window.TQGovRef.CHAR_BUDGET);
      if (ctx) base += '\n\n【写作材料】以下是从用户上传的文件中检索出的相关段落，可作为事实、数据、表述口径与行文风格的依据；不得虚构未给出的具体数据，不要整段照抄。\n' + ctx;
    }
    return base;
  }
  function generate() {
    if (busy) { toast('正在生成，请稍候'); return; }
    var input = ($('#wgInput').value || '').trim();
    if (!input && !uploads.length) { toast('写下要写什么，或上传写作材料'); return; }
    var type = $('#wgType').value, model = $('#wgModel').value, tk = token();
    busy = true; $('#wgGo').disabled = true;
    appendUser(input || ('请根据上传的 ' + uploads.length + ' 份材料写一份《' + type + '》'));
    $('#wgActions').hidden = true;
    status(uploads.length ? '正在检索 ' + uploads.length + ' 份写作材料…' : '正在用 ' + model + ' 生成《' + type + '》…');
    var messages = [
      { role: 'system', content: systemPrompt(type, input) },
      { role: 'user', content: input || ('请根据我上传的 ' + uploads.length + ' 份材料，撰写一份《' + type + '》。') }
    ];
    var url = 'https://api-inference.modelscope.cn/v1/chat/completions';
    var headers = { 'Content-Type': 'application/json' };
    if (tk) headers['Authorization'] = 'Bearer ' + tk;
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
      currentText = text; paintDoc(text);
      $('#wgActions').hidden = false;
      $('#wgWords').textContent = text.length + ' 字 · 固定公文版式';
      status('生成完成：《' + type + '》（' + text.length + ' 字，已套用固定排版格式）');
    }).catch(function (e) {
      appendError('生成失败：' + e.message);
      status('生成失败：' + e.message);
    }).then(function () { busy = false; $('#wgGo').disabled = false; });
  }
  function appendUser(text) {
    var empty = $('#wgEmpty'); if (empty) empty.parentNode.removeChild(empty);
    var chat = $('#wgChat');
    var row = document.createElement('div'); row.className = 'gdv-msg user';
    row.innerHTML = '<div class="gdv-tag">我</div><div class="gdv-bubble">' + esc(text) + '</div>';
    chat.appendChild(row); chat.scrollTop = chat.scrollHeight;
  }
  function paintDoc(text) {
    var chat = $('#wgChat');
    var row = document.createElement('div'); row.className = 'gdv-msg bot';
    var body = document.createElement('div'); body.className = 'gdv-bubble gdv-doc';
    if (window.TQGovFmt) body.innerHTML = window.TQGovFmt.previewHtml(window.TQGovFmt.parse(text));
    else body.textContent = text;
    row.innerHTML = '<div class="gdv-tag">文</div>';
    row.appendChild(body); chat.appendChild(row); chat.scrollTop = chat.scrollHeight;
  }
  function appendError(msg) {
    var chat = $('#wgChat');
    var row = document.createElement('div'); row.className = 'gdv-msg bot';
    row.innerHTML = '<div class="gdv-tag">文</div><div class="gdv-bubble gdv-err">' + esc(msg) + '</div>';
    chat.appendChild(row); chat.scrollTop = chat.scrollHeight;
  }
  function exportWord() {
    var text = currentText;
    if (!text || /^(生成|正在)/.test(text)) { toast('请先生成公文'); return; }
    var type = $('#wgType').value || '公文';
    var name = type + '_' + new Date().toISOString().slice(0, 10) + '.docx';
    if (!window.TQGovFmt || !window.docx) { toast('排版组件未加载，请刷新页面'); return; }
    try {
      var parsed = window.TQGovFmt.parse(text);
      window.TQGovFmt.buildDocx(parsed, { title: type }).then(function (blob) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = name;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
        toast('已按公文固定版式导出 Word');
      }).catch(function (e) { toast('导出失败：' + e.message); });
    } catch (e) { toast('导出失败：' + e.message); }
  }
  function copyText(t) {
    if (!t) { toast('还没有结果'); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t);
    var ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  window.TQNativeGovDoc = {
    render: render,
    _debug: {
      allPrompts: allPrompts, findPrompt: findPrompt, selectPrompt: selectPrompt,
      systemPrompt: systemPrompt, loadCustom: loadCustom,
      CUSTOM_KEY: CUSTOM_KEY, PICK_KEY: PICK_KEY
    }
  };
})();
