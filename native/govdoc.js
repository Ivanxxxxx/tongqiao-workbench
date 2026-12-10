/* 统侨科工作台 · 公文生成器 v3（固定公文版式）
 * 主功能：选文种 + 填要素 → 一键调用 AI 生成完整公文，可复制 / 导出 Word。
 * 素材库降级为「风格参考」抽屉：仍可检索、预览、引用，供生成时注入文风。
 * 用户输入要素原样拼进 user 消息；文种规范进 system prompt；不改用户填写的措辞。
 */
(function () {
  'use strict';
  var root = null, toast = null, items = [], cats = [], activeCat = '', keyword = '', activePath = '';
  var busy = false, currentText = '', TOKEN_KEY = 'tq_ms_token', QUOTE_KEY = 'tq_ai_quote';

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
  // 云端网关要求分享码，同源接口带不上就会返回「链接不完整」
  function msApi(p) {
    var sc = '';
    try { sc = new URLSearchParams(location.search).get('sharecode') || ''; } catch (e) {}
    var sep = p.indexOf('?') >= 0 ? '&' : '?';
    return 'msapi/' + p + (sc ? sep + 'sharecode=' + encodeURIComponent(sc) : '');
  }

  function render(host, ctx) {
    root = host; toast = (ctx && ctx.toast) || function () {};
    root.innerHTML =
      '<div class="cv-hero"><div><div class="ot-kicker">公文写作</div><h2>一键生成公文</h2>' +
      '<p>选文种、填要素，AI 按 GB/T 9704 规范直接生成可用全文。可复制，也可导出 Word 继续改。</p></div>' +
      '<div class="cv-badge" id="gdCount">加载中…</div></div>' +

      '<div class="wg-wrap">' +
        '<section class="wg-main">' +
          '<div class="wg-step"><span class="wg-stepn">1</span><b>选文种</b></div>' +
          '<div class="wg-types" id="wgTypes"></div>' +
          '<div class="wg-step"><span class="wg-stepn">2</span><b>填要素</b><span class="wg-tip">写清楚具体信息，生成更贴合；留空项 AI 会按常规补足</span></div>' +
          '<div class="wg-form" id="wgForm"></div>' +
          '<div class="wg-step"><span class="wg-stepn">3</span><b>生成</b></div>' +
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

        '<aside class="wg-ref">' +
          '<div class="wg-ref-h">风格参考素材 <button class="ot-btn ghost wg-ref-toggle" id="gdToggle">收起</button></div>' +
          '<div class="wg-ref-body" id="gdRefBody">' +
            '<div class="gd-bar"><input id="gdSearch" placeholder="搜索范文，如：统战 / 半年总结 / 通知" /></div>' +
            '<div class="gd-body"><div class="gd-list" id="gdList"></div><div class="gd-view"><pre id="gdText">选择左侧素材查看内容</pre></div></div>' +
            '<button class="ot-btn primary gd-quote" id="gdQuote">引用为本次文风</button>' +
            '<div class="wg-mini" id="wgQuoteTip">未引用素材</div>' +
          '</div>' +
          '<div class="wg-mini wg-ref-note">引用后，素材仅作为文风参考进系统提示词，不改你填写的要素。</div>' +
        '</aside>' +
      '</div>';

    $('#wgGo').onclick = generate;
    $('#wgReset').onclick = function () {
      if (busy) return;
      $$('#wgForm input, #wgForm textarea').forEach(function (x) { x.value = ''; });
      $('#wgOut').innerHTML = '<div class="wg-out-empty">生成的公文会显示在这里，可直接复制或导出 Word。</div>';
      currentText = '';
      $('#wgActions').hidden = true; status('已清空');
    };
    $('#wgCopy').onclick = function () { copyText(currentText || $('#wgOut').textContent); toast('全文已复制'); };
    $('#wgWord').onclick = exportWord;
    $('#gdToggle').onclick = function () {
      var b = $('#gdRefBody'), hide = !b.hidden;
      b.hidden = hide; this.textContent = hide ? '展开' : '收起';
    };
    $('#gdSearch').oninput = function () { keyword = this.value.trim(); drawList(); };
    $('#gdQuote').onclick = quoteCurrent;

    drawTypes();
    selectType('通知');
    load();
    showQuoteTip();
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
        (multi ? '<textarea rows="3" data-field="' + esc(f) + '" placeholder="填写' + esc(f) + '"></textarea>'
               : '<input data-field="' + esc(f) + '" placeholder="填写' + esc(f) + '" />') + '</label>';
    }).join('');
  }
  function formValues() {
    var o = {};
    $$('#wgForm [data-field]').forEach(function (x) { o[x.getAttribute('data-field')] = x.value.trim(); });
    return o;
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
    var q = null;
    try { q = JSON.parse(localStorage.getItem(QUOTE_KEY) || 'null'); } catch (e) {}
    if (q && q.text) base += '\n\n【文风参考】《' + q.title + '》，学习其结构、措辞与开头结尾方式，但不要照抄内容和具体事实。\n' + q.text.slice(0, 8000);
    return base;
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
    status('正在用 ' + model + ' 生成《' + type + '》…');
    var messages = [
      { role: 'system', content: systemPrompt(type) },
      { role: 'user', content: userPrompt(type, vals) }
    ];
    var url = 'https://api-inference.modelscope.cn/v1/chat/completions';
    var headers = { 'Content-Type': 'application/json' };
    if (tk) headers['Authorization'] = 'Bearer ' + tk;
    else url = msApi('v1/chat/completions'); // 云端服务端 Token 兜底，用户免填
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
      paintDoc(text);
      $('#wgActions').hidden = false;
      $('#wgWords').textContent = text.length + ' 字 · 固定公文版式';
      status('生成完成：' + type + '（' + text.length + ' 字，已套用固定排版格式）');
    }).catch(function (e) {
      $('#wgOut').textContent = '生成失败：' + e.message;
      status('生成失败：' + e.message);
    }).then(function () { busy = false; $('#wgGo').disabled = false; });
  }

  // 按固定版式渲染预览（所见即所得）
  function paintDoc(text) {
    var host = $('#wgOut');
    if (!host) return;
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

  // ---------- 风格参考素材（保留检索/预览/引用，供回归与实用） ----------
  function load() {
    fetch('govdoc/manifest.json?v=46').then(function (r) {
      if (!r.ok) throw new Error('索引加载失败');
      return r.json();
    }).then(function (d) {
      items = d.items || [];
      var c = {};
      items.forEach(function (x) { c[x.cat] = (c[x.cat] || 0) + 1; });
      cats = Object.keys(c).sort();
      $('#gdCount').textContent = items.length + ' 份参考素材';
      drawList();
    }).catch(function (e) { status('素材索引加载失败：' + e.message); });
  }
  function visible() {
    return items.filter(function (x) {
      if (activeCat && x.cat !== activeCat) return false;
      if (!keyword) return true;
      var k = keyword.toLowerCase();
      return (x.title + ' ' + x.cat + ' ' + x.path).toLowerCase().indexOf(k) >= 0;
    });
  }
  function drawList() {
    $('#gdList').innerHTML = visible().slice(0, 300).map(function (x) {
      return '<button class="gd-item' + (activePath === x.path ? ' on' : '') + '" data-path="' + esc(x.path) + '">' +
        '<b>' + esc(x.title) + '</b><i>' + esc(x.cat) + '</i></button>';
    }).join('') || '<div class="gd-empty">没有匹配素材</div>';
    $$('#gdList .gd-item').forEach(function (b) { b.onclick = function () { openDoc(b.getAttribute('data-path')); }; });
  }
  function openDoc(path) {
    activePath = path; drawList();
    fetch('govdoc/' + encodeURI(path) + '?v=46').then(function (r) {
      if (!r.ok) throw new Error('读取失败'); return r.text();
    }).then(function (txt) { $('#gdText').textContent = txt; status('已打开参考素材（' + txt.length + ' 字）'); })
      .catch(function (e) { $('#gdText').textContent = '读取失败：' + e.message; });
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
    var q = null;
    try { q = JSON.parse(localStorage.getItem(QUOTE_KEY) || 'null'); } catch (e) {}
    $('#wgQuoteTip').textContent = q ? '已引用《' + q.title + '》作为文风参考' : '未引用素材';
  }
  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t);
    var ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  window.TQNativeGovDoc = { render: render };
})();
