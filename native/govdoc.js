/* 统侨科工作台 · 公文写作 v49（融合提示词库 + 固定版式 + 参考库检索）
 * 版式：左侧提示词列表（分类/搜索/新增/编辑/删除），右侧公文工作区。
 * 流程：选文种 → 填要素 → 选一条提示词当本次写作风格/要求 → 上传参考文件 → 生成。
 * system = 公文规范 + GB/T 9704 固定版式 + 选中提示词 + 参考库相关片段；
 * user   = 用户填写的要素（原样，不改写措辞）。
 * 结果按固定版式预览，可复制 / 导出真 .docx。
 */
(function () {
  'use strict';
  var root = null, toast = null, busy = false, currentText = '';
  var TOKEN_KEY = 'tq_ms_token', QUOTE_KEY = 'tq_ai_quote';
  var CUSTOM_KEY = 'tq_prompts_custom', PICK_KEY = 'tq_promptlib_picked';
  var DATA = window.TQPromptData || { categories: [], items: [] };
  var uploads = [], picked = [], custom = [], promptPicked = [];
  var items = [], cats = [], activeCat = '', keyword = '', activePath = '';
  var cat = '全部', pKeyword = '', activeId = '', editing = null;

  var TYPES = [
    { id: '通知', desc: '发布事项、传达要求', fields: ['事由', '主送机关', '正文要点', '落款单位'] },
    { id: '请示', desc: '请求指示或批准', fields: ['请示事由', '请求事项', '依据与理由', '落款单位'] },
    { id: '报告', desc: '汇报工作、反映情况', fields: ['报告主题', '工作情况', '问题与建议', '落款单位'] },
    { id: '函', desc: '不相隶属机关商洽询问', fields: ['事由', '收文单位', '商洽事项', '落款单位'] },
    { id: '讲话稿', desc: '会议、活动讲话', fields: ['场合', '讲话主题', '要点提纲', '讲话人'] },
    { id: '工作总结', desc: '阶段工作回顾', fields: ['总结周期', '主要工作', '成效数据', '下一步打算'] },
    { id: '工作方案', desc: '专项工作部署', fields: ['方案名称', '目标', '主要任务', '保障措施'] },
    { id: '会议纪要', desc: '会议议定事项', fields: ['会议名称', '时间地点', '参会人员', '议定事项'] },
    { id: '通报', desc: '表彰、批评、情况通报', fields: ['通报事由', '事实情况', '处理意见', '落款单位'] }
  ];
  var MODELS = ['Qwen/Qwen3.8-Flash-Next', 'Qwen/Qwen4-35B-A3B', 'ZhipuAI/GLM-5.2', 'deepseek-ai/DeepSeek-V4.1-Flash'];

  function $(s) { return root.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(root.querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function status(m) { var s = $('#gdStatus'); if (s) s.textContent = m; }
  function token() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function msApi(p) {
    var sc = '';
    try { sc = new URLSearchParams(location.search).get('sharecode') || ''; } catch (e) {}
    var sep = p.indexOf('?') >= 0 ? '&' : '?';
    return 'msapi/' + p + (sc ? sep + 'sharecode=' + encodeURIComponent(sc) : '');
  }
  function loadCustom() { try { var a = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function saveCustom() { try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom)); return true; } catch (e) { return false; } }
  function loadPromptPicked() { try { var a = JSON.parse(localStorage.getItem(PICK_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function savePromptPicked() { try { localStorage.setItem(PICK_KEY, JSON.stringify(promptPicked)); } catch (e) {} }

  // ---------- 渲染 ----------
  function render(host, ctx) {
    root = host; toast = (ctx && ctx.toast) || function () {};
    custom = loadCustom();
    promptPicked = loadPromptPicked();
    root.innerHTML =
      '<div class="cv-hero"><div><div class="ot-kicker">公文写作</div><h2>选提示词、填要素，一键成文</h2>' +
      '<p>左侧挑一条写作提示词当本次风格要求，AI 按 GB/T 9704 固定版式生成公文全文；可复制，也可导出 Word 继续改。</p></div>' +
      '<div class="cv-badge" id="gdCount">' + allPrompts().length + ' 条提示词</div></div>' +

      '<div class="pl-wrap">' +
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

        '<section class="pl-main">' +
          '<div class="wg-step"><span class="wg-stepn">1</span><b>选文种</b></div>' +
          '<div class="wg-types" id="wgTypes"></div>' +

          '<div class="wg-step"><span class="wg-stepn">2</span><b>填要素</b><span class="wg-tip">写清楚具体信息，生成更贴合；留空项 AI 会按常规补足</span></div>' +
          '<div class="wg-form" id="wgForm"></div>' +

          '<div class="wg-step"><span class="wg-stepn">3</span><b>本次写作提示词</b><span class="wg-tip">选中后可修改，只影响本次生成，不会覆盖库里的原文</span></div>' +
          '<div class="pl-prompt-box">' +
            '<div class="pl-prompt-head"><b id="plSelTitle">未选择提示词（按公文规范生成）</b><span class="wg-mini" id="plSelMeta"></span></div>' +
            '<textarea id="plPrompt" rows="6" placeholder="从左侧选一条提示词，或在这里自己写本次写作要求"></textarea>' +
          '</div>' +

          '<div class="wg-step"><span class="wg-stepn">4</span><b>上传参考文件（可选）</b><span class="wg-tip">勾选后生成时检索相关段落注入，文件只存本机</span></div>' +
          '<div class="gd-upload" id="gdUploadBox">' +
            '<label class="ot-btn ghost gd-uplabel">＋ 上传参考文件' +
              '<input type="file" id="gdFiles" multiple accept=".doc,.docx,.pdf,.txt,.md,.markdown,.csv,.json" hidden /></label>' +
            '<span class="wg-mini">docx / pdf / txt / md，单个≤8MB；与公文写作共用文件库</span>' +
          '</div>' +
          '<div class="gd-picked" id="gdPicked"></div>' +
          '<div class="pl-refs" id="plRefs"></div>' +
          '<div class="gd-bar"><input id="gdSearch" placeholder="搜标题或正文，如：统战 / 总结 / 通知" /></div>' +
          '<div class="wg-mini gd-refstat" id="gdRefStat">内置 0 份</div>' +
          '<div class="gd-body" id="gdRefBody">' +
            '<div class="gd-list" id="gdList"></div>' +
            '<div class="gd-view"><pre id="gdText">选择左侧素材查看内容</pre></div>' +
          '</div>' +
          '<button class="ot-btn ghost gd-quote" id="gdQuote">引用为本次文风</button>' +
          '<div class="wg-mini" id="wgQuoteTip">未引用素材</div>' +

          '<div class="wg-step"><span class="wg-stepn">5</span><b>生成</b></div>' +
          '<div class="wg-genbar">' +
            '<label class="cv-opt"><span>模型</span><select id="wgModel">' + MODELS.map(function (m) { return '<option value="' + m + '">' + m + '</option>'; }).join('') + '</select></label>' +
            '<button class="ot-btn primary" id="wgGo">生成公文</button>' +
            '<button class="ot-btn ghost" id="wgReset">清空</button>' +
          '</div>' +
          '<div class="wg-out" id="wgOut"><div class="wg-out-empty">生成的公文会显示在这里，可直接复制或导出 Word。</div></div>' +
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
    $('#wgReset').onclick = function () {
      if (busy) return;
      $$('#wgForm input, #wgForm textarea').forEach(function (x) { x.value = ''; });
      $('#wgOut').innerHTML = '<div class="wg-out-empty">生成的公文会显示在这里，可直接复制或导出 Word。</div>';
      currentText = ''; $('#wgActions').hidden = true; status('已清空要素与结果');
    };
    $('#wgCopy').onclick = function () { copyText(currentText || $('#wgOut').textContent); toast('全文已复制'); };
    $('#wgWord').onclick = exportWord;
    $('#gdSearch').oninput = function () { keyword = this.value.trim(); drawMatList(); };
    $('#gdQuote').onclick = quoteCurrent;
    $('#gdFiles').onchange = onFiles;
    $('#plAdd').onclick = openNew;
    $('#plFormCancel').onclick = closeForm;
    $('#plFSave').onclick = saveForm;
    $('#plSearch').oninput = function () { pKeyword = this.value.trim(); drawPromptList(); };

    drawTypes();
    selectType('通知');
    uploads = window.TQGovRef ? window.TQGovRef.loadUploads() : [];
    picked = window.TQGovRef ? window.TQGovRef.loadPicked() : [];
    drawCats(); drawPromptList(); drawPicked(); drawRefs();
    load();
    showQuoteTip();
    status('已加载 ' + allPrompts().length + ' 条提示词，选一条作为本次写作要求');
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
    activeId = ''; editing = null;
    $('#plPrompt').value = '';
    $('#plSelTitle').textContent = '未选择提示词（按公文规范生成）';
    $('#plSelMeta').textContent = '';
  }
  function selectPrompt(id) {
    var p = findPrompt(id); if (!p) return;
    activeId = id; editing = null;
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

  // ---------- 文种与表单 ----------
  function drawTypes() {
    $('#wgTypes').innerHTML = TYPES.map(function (t) {
      return '<button class="wg-type" data-type="' + t.id + '" title="' + t.desc + '">' + t.id + '</button>';
    }).join('');
    $$('#wgTypes .wg-type').forEach(function (b) { b.onclick = function () { selectType(b.getAttribute('data-type')); }; });
  }
  function selectType(t) {
    $$('#wgTypes .wg-type').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-type') === t); });
    var cur = TYPES.filter(function (x) { return x.id === t; })[0] || TYPES[0];
    $('#wgForm').innerHTML = cur.fields.map(function (f, i) {
      var multi = /要点|情况|理由|事项|工作|打算|任务|保障|提纲/.test(f);
      return '<label class="wg-field"><span>' + esc(f) + (multi ? ' <i>可多行</i>' : '') + '</span>' +
        (multi ? '<textarea rows="2" data-field="' + esc(f) + '" placeholder="填写' + esc(f) + '"></textarea>'
               : '<input data-field="' + esc(f) + '" placeholder="填写' + esc(f) + '" />') + '</label>';
    }).join('');
  }
  function formValues() {
    var o = {};
    $$('#wgForm [data-field]').forEach(function (x) { o[x.getAttribute('data-field')] = x.value.trim(); });
    return o;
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
      window.TQGovRef.savePicked(picked);
      drawMatList(); drawPicked(); drawRefs();
      toast('已加入 ' + recs.length + ' 份参考文件');
      status('已加入 ' + recs.length + ' 份参考文件');
    }).catch(function (err) { e.target.value = ''; toast(err.message); status('解析失败：' + err.message); });
  }
  function pickedDocs() {
    var map = {}; items.concat(uploads).forEach(function (x) { map[x.path] = x; });
    return picked.map(function (p) { return map[p]; }).filter(Boolean);
  }
  function drawRefs() {
    var host = $('#plRefs'); if (!host) return;
    if (!uploads.length) { host.innerHTML = '<div class="wg-mini">上传参考文件后可在此勾选</div>'; return; }
    host.innerHTML = uploads.map(function (x) {
      var on = picked.indexOf(x.path) >= 0;
      return '<label class="gd-chip pl-ref' + (on ? ' on' : '') + '"><input type="checkbox" data-ref="' + esc(x.path) + '"' + (on ? ' checked' : '') + ' /> ' + esc(x.title) + '</label>';
    }).join('');
    $$('#plRefs [data-ref]').forEach(function (cb) {
      cb.onchange = function () {
        var p = cb.getAttribute('data-ref');
        picked = picked.filter(function (x) { return x !== p; });
        if (cb.checked) picked.push(p);
        window.TQGovRef && window.TQGovRef.savePicked(picked);
        drawPicked(); drawRefs(); drawMatList();
      };
    });
  }
  function drawPicked() {
    var host = $('#gdPicked'); if (!host) return;
    if (!picked.length) { host.innerHTML = '<span class="wg-mini">勾选多篇材料，生成时按相关度检索使用</span>'; return; }
    var map = {}; items.concat(uploads).forEach(function (x) { map[x.path] = x; });
    host.innerHTML = picked.map(function (p) {
      var it = map[p]; if (!it) return '';
      return '<span class="gd-chip">' + esc(it.title) + '<b data-rm="' + esc(p) + '">×</b></span>';
    }).join('');
    $$('#gdPicked b[data-rm]').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var p = b.getAttribute('data-rm');
        picked = picked.filter(function (x) { return x !== p; });
        window.TQGovRef && window.TQGovRef.savePicked(picked);
        if (p.indexOf('upload:') === 0 && window.TQGovRef) uploads = window.TQGovRef.removeUpload(p);
        drawMatList(); drawPicked(); drawRefs();
      };
    });
  }

  // ---------- 生成 ----------
  function systemPrompt(type) {
    var fmt = window.TQGovFmt && window.TQGovFmt.SPEC ? window.TQGovFmt.SPEC : '';
    var base = '你是党政机关公文写作助手。请按 GB/T 9704-2012 与《党政机关公文处理工作条例》撰写一份《' + type + '》。' +
      '语言庄重严谨，避免口语和空泛套话；正文结构清晰、可直接套用；不要编造具体数据，凡用户未给出的数字与名称用规范占位（如 XXXX）并保留。' +
      (fmt ? '\n' + fmt : '');
    if (type === '请示') base += '结尾用“妥否，请批复”。';
    else if (type === '报告') base += '结尾用“以上报告，请审阅”。';
    else if (type === '通知') base += '结尾用“特此通知”。';
    else if (type === '函') base += '结尾用“特此函复”或“盼予函复”。';
    // 用户选中的提示词：作为本次写作风格/要求注入（用户改过的版本为准）
    var up = ($('#plPrompt').value || '').trim();
    if (up) base += '\n\n【本次写作提示词】以下是用户为本次写作指定的风格与要求，请在遵守公文规范的前提下贯彻：\n' + up;
    // 参考库：勾选的材料按相关度检索片段注入
    var refs = pickedDocs();
    if (refs.length && window.TQGovRef) {
      var ctx = window.TQGovRef.buildContext(refs, collectedQuery(), type, window.TQGovRef.CHAR_BUDGET);
      if (ctx) base += '\n\n【参考资料库】以下是从你勾选的 ' + refs.length + ' 份材料中检索出的相关段落。可参考其中的事实、数据、表述口径与行文风格；不得虚构未给出的具体数据，不要整段照抄。\n' + ctx;
    }
    // 兼容旧的单篇引用
    var q = null;
    try { q = JSON.parse(localStorage.getItem(QUOTE_KEY) || 'null'); } catch (e) {}
    if (q && q.text) base += '\n\n【文风参考】《' + q.title + '》，学习其结构、措辞与开头结尾方式，但不要照抄内容和具体事实。\n' + q.text.slice(0, 8000);
    return base;
  }
  function collectedQuery() {
    var vals = formValues();
    var up = ($('#plPrompt').value || '').trim();
    return Object.keys(vals).map(function (k) { return vals[k]; }).filter(Boolean).join(' ') + ' ' + up + ' ' + keyword;
  }
  function userPrompt(type, vals) {
    var lines = ['请撰写《' + type + '》，以下是我已填写的要素，请原样作为事实依据，不要改写或删除：'];
    Object.keys(vals).forEach(function (k) { lines.push('【' + k + '】' + (vals[k] || '（未提供，按常规补足）')); });
    lines.push('请直接给出完整公文全文，不要解释写作思路。');
    return lines.join('\n');
  }
  function generate() {
    if (busy) { toast('正在生成，请稍候'); return; }
    var type = ($$('#wgTypes .wg-type.on')[0] || {}).getAttribute ? $$('#wgTypes .wg-type.on')[0].getAttribute('data-type') : '通知';
    var vals = formValues();
    var hasInput = Object.keys(vals).some(function (k) { return !!vals[k]; });
    if (!hasInput) { toast('至少填写一项要素'); return; }
    var model = $('#wgModel').value, tk = token();
    busy = true; $('#wgGo').disabled = true;
    $('#wgOut').innerHTML = '<div class="wg-out-empty">正在生成，请稍候…</div>';
    status(picked.length ? '正在检索 ' + picked.length + ' 份参考资料…' : '正在用 ' + model + ' 生成《' + type + '》…');
    ensurePickedText().then(function () {
      var messages = [
        { role: 'system', content: systemPrompt(type) },
        { role: 'user', content: userPrompt(type, vals) }
      ];
      var url = 'https://api-inference.modelscope.cn/v1/chat/completions';
      var headers = { 'Content-Type': 'application/json' };
      if (tk) headers['Authorization'] = 'Bearer ' + tk;
      else url = msApi('v1/chat/completions');
      return fetch(url, {
        method: 'POST', headers: headers,
        body: JSON.stringify({ model: model, messages: messages, stream: false, temperature: 0.5 })
      });
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error('HTTP ' + r.status + ' ' + String(t).slice(0, 120)); });
      return r.json();
    }).then(function (d) {
      var text = d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
      if (!text) throw new Error('模型未返回内容');
      currentText = text; paintDoc(text);
      $('#wgActions').hidden = false;
      $('#wgWords').textContent = text.length + ' 字 · 固定公文版式';
      status('生成完成：' + type + '（' + text.length + ' 字，已套用固定排版格式）');
    }).catch(function (e) {
      $('#wgOut').textContent = '生成失败：' + e.message;
      status('生成失败：' + e.message);
    }).then(function () { busy = false; $('#wgGo').disabled = false; });
  }
  function paintDoc(text) {
    var host = $('#wgOut'); if (!host) return;
    if (!window.TQGovFmt) { host.textContent = text; return; }
    host.innerHTML = window.TQGovFmt.previewHtml(window.TQGovFmt.parse(text));
  }
  function exportWord() {
    var text = currentText;
    if (!text || /^(生成|正在)/.test(text)) { toast('请先生成公文'); return; }
    var type = ($$('#wgTypes .wg-type.on')[0] || {}).textContent || '公文';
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

  // ---------- 内置参考素材 ----------
  function load() {
    fetch('govdoc/manifest.json?v=49').then(function (r) {
      if (!r.ok) throw new Error('索引加载失败'); return r.json();
    }).then(function (d) {
      items = d.items || [];
      var c = {}; items.forEach(function (x) { c[x.cat] = (c[x.cat] || 0) + 1; });
      cats = Object.keys(c).sort();
      $('#gdCount').textContent = allPrompts().length + ' 条提示词 · ' + items.length + ' 份参考';
      drawMatList(); drawPicked(); drawRefs();
    }).catch(function (e) { status('素材索引加载失败：' + e.message); });
  }
  function visibleMats() {
    return items.concat(uploads).filter(function (x) {
      if (activeCat && x.cat !== activeCat) return false;
      if (!keyword) return true;
      var k = keyword.toLowerCase();
      var hay = (x.title + ' ' + x.cat + ' ' + x.path + ' ' + (x.text || '')).toLowerCase();
      return hay.indexOf(k) >= 0;
    });
  }
  function drawMatList() {
    var host = $('#gdList'); if (!host) return;
    host.innerHTML = visibleMats().slice(0, 300).map(function (x) {
      var on = picked.indexOf(x.path) >= 0 ? ' picked' : '';
      return '<button class="gd-item' + (activePath === x.path ? ' on' : '') + on + '" data-path="' + esc(x.path) + '">' +
        '<span class="gd-chk">' + (on ? '✓' : '') + '</span>' +
        '<b>' + esc(x.title) + '</b><i>' + esc(x.cat) + '</i></button>';
    }).join('') || '<div class="gd-empty">没有匹配素材</div>';
    $$('#gdList .gd-item').forEach(function (b) { b.onclick = function () { togglePick(b.getAttribute('data-path')); }; });
    if ($('#gdRefStat')) $('#gdRefStat').textContent = '内置 ' + items.length + ' 份 · 我的文件 ' + uploads.length + ' 份 · 已勾选 ' + picked.length + ' 份';
  }
  function togglePick(path) {
    var i = picked.indexOf(path);
    if (i >= 0) picked.splice(i, 1); else picked.push(path);
    window.TQGovRef && window.TQGovRef.savePicked(picked);
    activePath = path; drawMatList(); drawPicked(); drawRefs(); previewDoc(path);
  }
  function previewDoc(path) {
    var it = items.concat(uploads).filter(function (x) { return x.path === path; })[0];
    if (!it) return;
    if (it.text != null) { $('#gdText').textContent = it.text; status('已打开《' + it.title + '》（' + it.text.length + ' 字）'); return; }
    fetch('govdoc/' + encodeURI(path) + '?v=49').then(function (r) {
      if (!r.ok) throw new Error('读取失败'); return r.text();
    }).then(function (txt) {
      it.text = txt; $('#gdText').textContent = txt; status('已打开参考素材（' + txt.length + ' 字）');
    }).catch(function (e) { $('#gdText').textContent = '读取失败：' + e.message; });
  }
  function ensurePickedText() {
    var map = {}; items.concat(uploads).forEach(function (x) { map[x.path] = x; });
    var jobs = picked.filter(function (p) { return map[p] && map[p].text == null && p.indexOf('upload:') !== 0; })
      .map(function (p) {
        return fetch('govdoc/' + encodeURI(p) + '?v=49').then(function (r) { return r.ok ? r.text() : ''; })
          .then(function (t) { map[p].text = t; }).catch(function () {});
      });
    return Promise.all(jobs);
  }
  function quoteCurrent() {
    var text = $('#gdText').textContent || '';
    if (!activePath || text.indexOf('读取失败') === 0 || text.indexOf('选择左侧') === 0) { toast('请先打开一篇素材'); return; }
    var it = items.filter(function (x) { return x.path === activePath; })[0];
    try {
      localStorage.setItem(QUOTE_KEY, JSON.stringify({ title: it ? it.title : activePath, path: activePath, text: text.slice(0, 12000), at: Date.now() }));
      toast('已设为文风参考'); showQuoteTip();
      status('已引用《' + (it ? it.title : activePath) + '》作为文风参考。');
    } catch (e) { toast('引用失败：' + e.message); }
  }
  function showQuoteTip() {
    var q = null; try { q = JSON.parse(localStorage.getItem(QUOTE_KEY) || 'null'); } catch (e) {}
    $('#wgQuoteTip').textContent = q ? '已引用《' + q.title + '》作为文风参考' : '未引用素材';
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
    // 调试入口（回归脚本用）
    _debug: {
      allPrompts: allPrompts, findPrompt: findPrompt, selectPrompt: selectPrompt,
      systemPrompt: systemPrompt, loadCustom: loadCustom,
      CUSTOM_KEY: CUSTOM_KEY, PICK_KEY: PICK_KEY
    }
  };
})();
