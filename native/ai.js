/* 统侨科工作台 · AI 助手 v1（魔搭 ModelScope）
 * 文本模型：浏览器直连 api-inference.modelscope.cn/v1，CORS 已实测允许，用户 Token 只存本机 localStorage。
 * 模型列表：实时拉取 /v1/models，缓存作断网兜底；图片生成：走同源 /msapi 代理（需云端 Python 服务）。
 * 用户输入原样作为 user content 发给模型；公文素材只进 system prompt，不改用户消息。
 */
(function () {
  'use strict';
  var root = null, toast = null;
  var MODELS = [], activeCat = 'gov', selected = '', busy = false;
  var proxyOK = false, modelTime = 0;

  var TOKEN_KEY = 'tq_ms_token', MODEL_KEY = 'tq_ms_models_cache', HIST_KEY = 'tq_ai_history', QUOTE_KEY = 'tq_ai_quote';
  var API = 'https://api-inference.modelscope.cn/v1';
  var CATS = [
    { id: 'gov', name: '公文写作', tip: '请示/报告/通知/讲话稿/工作总结', pick: isGov },
    { id: 'chat', name: '通用对话', tip: '问答、润色、翻译、梳理材料', pick: isChat },
    { id: 'code', name: '代码编程', tip: '脚本、表格处理、正则、排错', pick: isCode },
    { id: 'vision', name: '图片理解', tip: '看图说话、图表解读、材料识别', pick: isVision },
    { id: 'image', name: '图片生成', tip: '文生图/图片编辑，异步任务', pick: isImage },
    { id: 'all', name: '全部模型', tip: '魔搭当前开放的推理模型', pick: function () { return true; } }
  ];
  var RECO = {
    'Qwen/Qwen3.8-Flash-Next': 100, 'Qwen/Qwen4-35B-A3B': 98, 'ZhipuAI/GLM-5.2': 96,
    'deepseek-ai/DeepSeek-V4.1-Flash': 94, 'MiniMax/MiniMax-M3': 92,
    'moonshotai/Kimi-K3.1-Pro': 90, 'Qwen/Qwen3.5-397B-A17B': 88, 'Qwen/Qwen3.5-35B-A3B': 86
  };
  var AIGC = [
    { id: 'Qwen/Qwen-Image-2.1', name: 'Qwen 图片生成 2.1', note: '中文海报字准，官方 AIGC 异步接口', owned_by: 'Qwen' },
    { id: 'Tongyi-MAI/Z-Image-Turbo', name: 'Z-Image Turbo', note: '快速文生图', owned_by: 'Tongyi-MAI' },
    { id: 'MiniMax/MiniMax-H3-Image', name: 'MiniMax H3 图片', note: '高质量文生图', owned_by: 'MiniMax' },
    { id: 'lightx2v/Qwen-Image-2512-Lightning', name: 'Qwen Image 2512 Lightning', note: '轻量快速，约 2 魔粒/张', owned_by: 'lightx2v' }
  ];

  function $(s) { return root.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(root.querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function status(m) { var s = $('#aiStatus'); if (s) s.textContent = m; }
  function token() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }

  function isCode(id) { return /code|coder|sql|program/i.test(id); }
  function isImage(id) { return /image|flux|diffusion|kolors|seedream|z-image|h3-image|edit/i.test(id); }
  function isVision(id) { return /vl|vision|multimodal|image-text|internvl/i.test(id) && !isImage(id); }
  function isGov(id) { return !isCode(id) && !isImage(id) && !isVision(id) && /qwen|glm|deepseek|ernie|minimax|kimi|step|intern|longcat|nex|compass|xing|med/i.test(id); }
  function isChat(id) { return !isCode(id) && !isImage(id) && !isVision(id); }

  function render(host, ctx) {
    root = host; toast = (ctx && ctx.toast) || function () {};
    root.innerHTML =
      '<div class="cv-hero"><div><div class="ot-kicker">AI 助手 · 魔搭</div><h2>选模型，直接对话</h2>' +
      '<p>模型列表实时从魔搭拉取；输入内容原样发给模型。公文素材只作为系统提示词引用，不改你的输入。</p></div>' +
      '<div class="cv-badge" id="aiBadge">加载模型…</div></div>' +
      '<div class="ai-wrap">' +
        '<aside class="ai-side">' +
          '<div class="ai-side-h">分类选模型</div><div id="aiCats"></div>' +
          '<div class="ai-side-h">模型</div><div class="ai-search"><input id="aiModelSearch" placeholder="搜索模型 ID" /></div>' +
          '<div class="ai-models" id="aiModels"></div>' +
          '<button class="ot-btn ghost ai-refresh" id="aiRefresh">↻ 实时更新模型</button>' +
          '<div class="ai-mini" id="aiModelInfo"></div>' +
        '</aside>' +
        '<section class="ai-main">' +
          '<div class="ai-bar">' +
            '<label class="cv-opt"><span>系统提示词</span><select id="aiSystem">' +
              '<option value="gov">公文写作（GB/T 9704）</option><option value="plain">通用助手</option>' +
              '<option value="polish">材料润色</option><option value="image">图片提示词</option>' +
            '</select></label>' +
            '<button class="ot-btn ghost" id="aiQuoteBtn">引用素材</button>' +
            '<button class="ot-btn ghost" id="aiClearQuote">清除引用</button>' +
          '</div>' +
          '<div class="ai-quote" id="aiQuote"></div>' +
          '<div class="ai-chat" id="aiChat"></div>' +
          '<div class="ai-compose">' +
            '<textarea id="aiInput" rows="3" placeholder="输入你想让模型做的事。你写什么，模型就收到什么。"></textarea>' +
            '<div class="ai-actions"><button class="ot-btn ghost" id="aiClear">清空对话</button>' +
            '<button class="ot-btn primary" id="aiSend">发送</button></div>' +
          '</div>' +
          '<div class="ai-status" id="aiStatus"></div>' +
          '<details class="ai-settings"><summary>魔搭设置（Token 只存本机，不同步云端）</summary>' +
            '<div class="ai-setrow"><input type="password" id="aiToken" placeholder="粘贴 ModelScope Access Token（ms-...）" />' +
            '<button class="ot-btn ghost" id="aiSaveToken">保存</button></div>' +
            '<div class="ai-mini">获取地址：魔搭账号 → Access Token。每日登录自动到账 200 魔粒，绑定阿里云另加 50。' +
            '文本模型浏览器直连；图片生成需要云端同源代理。</div>' +
          '</details>' +
        '</section>' +
      '</div>';

    $('#aiToken').value = token();
    $('#aiRefresh').onclick = function () { loadModels(true); };
    $('#aiSaveToken').onclick = function () {
      try { localStorage.setItem(TOKEN_KEY, $('#aiToken').value.trim()); toast('Token 已保存在本机'); status('Token 已保存，只用于本机浏览器请求魔搭。'); }
      catch (e) { toast('保存失败：' + e.message); }
    };
    $('#aiModelSearch').oninput = drawModels;
    $('#aiSend').onclick = send;
    $('#aiClear').onclick = function () { if (busy) return; $('#aiChat').innerHTML = ''; saveHistory([]); status('对话已清空'); };
    $('#aiQuoteBtn').onclick = showQuote;
    $('#aiClearQuote').onclick = function () { try { localStorage.removeItem(QUOTE_KEY); } catch (e) {} showQuote(); toast('已清除引用'); };
    $('#aiInput').onkeydown = function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    };

    drawCats();
    loadHistory();
    showQuote();
    loadModels(false);
    fetch('msapi/health').then(function (r) { return r.ok; }).then(function (ok) {
      proxyOK = ok;
      status(ok ? '图片生成代理已就绪；文本模型可直接对话。' : '当前是纯静态版：文本模型可直接对话，图片生成需云端代理。');
    }).catch(function () { proxyOK = false; });
  }

  function loadModels(force) {
    status('正在从魔搭拉取实时模型列表…');
    var cached = null;
    try { cached = JSON.parse(localStorage.getItem(MODEL_KEY) || 'null'); } catch (e) {}
    if (cached && cached.data && !force) { MODELS = cached.data; modelTime = cached.at || 0; afterModels('已读取本机缓存，正在校验更新…'); }
    var url = API + '/models?cb=' + Date.now();
    fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) {
      var arr = (d.data || []).map(function (m) { return { id: m.id, owned_by: m.owned_by || '', note: '', live: true }; });
      if (!arr.length) throw new Error('模型列表为空');
      MODELS = arr; modelTime = Date.now();
      try { localStorage.setItem(MODEL_KEY, JSON.stringify({ at: modelTime, data: arr })); } catch (e) {}
      afterModels('模型列表已实时更新：' + arr.length + ' 个');
    }).catch(function (e) {
      status('模型列表实时更新失败（' + e.message + '）' + (MODELS.length ? '，本机缓存仍可用。' : '，请稍后重试。'));
      afterModels('');
    });
  }
  function afterModels(msg) {
    MODELS.sort(function (a, b) { return (RECO[b.id] || 0) - (RECO[a.id] || 0) || a.id.localeCompare(b.id); });
    if (!selected || !MODELS.some(function (m) { return m.id === selected; })) {
      selected = (MODELS.filter(function (m) { return RECO[m.id]; })[0] || MODELS[0] || {}).id || '';
    }
    $('#aiBadge').textContent = MODELS.length + ' 个模型';
    $('#aiModelInfo').textContent = (modelTime ? '更新于 ' + new Date(modelTime).toLocaleString('zh-CN') : '本机缓存') + ' · 点上方实时更新';
    drawCats(); drawModels();
    if (msg) status(msg);
  }

  function drawCats() {
    $('#aiCats').innerHTML = CATS.map(function (c) {
      var n = MODELS.filter(function (m) { return c.pick(m.id); }).length + (c.id === 'image' ? AIGC.length : 0);
      return '<button class="ai-cat' + (activeCat === c.id ? ' on' : '') + '" data-cat="' + c.id + '" title="' + esc(c.tip) + '">' + esc(c.name) + '<i>' + n + '</i></button>';
    }).join('');
    $$('#aiCats .ai-cat').forEach(function (b) {
      b.onclick = function () { activeCat = b.getAttribute('data-cat'); drawCats(); drawModels(); };
    });
  }
  function pool() {
    var cat = CATS.filter(function (c) { return c.id === activeCat; })[0] || CATS[0];
    var arr = MODELS.filter(function (m) { return cat.pick(m.id); });
    if (activeCat === 'image') arr = arr.concat(AIGC);
    if (activeCat === 'all') arr = arr.concat(AIGC);
    var kw = ($('#aiModelSearch') && $('#aiModelSearch').value || '').trim().toLowerCase();
    if (kw) arr = arr.filter(function (m) { return m.id.toLowerCase().indexOf(kw) >= 0 || (m.note || '').indexOf(kw) >= 0; });
    return arr;
  }
  function drawModels() {
    var arr = pool();
    $('#aiModels').innerHTML = arr.length ? arr.map(function (m) {
      var reco = RECO[m.id] ? '<span class="ai-reco">推荐</span>' : '';
      return '<button class="ai-model' + (m.id === selected ? ' on' : '') + '" data-id="' + esc(m.id) + '">' +
        '<b>' + esc(m.id) + '</b>' + reco + '<i>' + esc(m.note || m.owned_by || '') + '</i></button>';
    }).join('') : '<div class="gd-empty">这个分类没有模型</div>';
    $$('#aiModels .ai-model').forEach(function (b) {
      b.onclick = function () {
        selected = b.getAttribute('data-id'); drawModels();
        status('已选模型：' + selected);
      };
    });
  }

  function addMsg(role, text, html) {
    var d = document.createElement('div');
    d.className = 'ai-msg ' + (role === 'user' ? 'user' : 'bot');
    if (html) d.innerHTML = text; else d.textContent = text;
    $('#aiChat').appendChild(d);
    $('#aiChat').scrollTop = $('#aiChat').scrollHeight;
    return d;
  }
  function loadHistory() {
    try {
      var h = JSON.parse(localStorage.getItem(HIST_KEY) || '[]');
      h.slice(-30).forEach(function (m) { addMsg(m.role, m.text, m.role === 'user'); });
    } catch (e) {}
  }
  function saveHistory(h) { try { localStorage.setItem(HIST_KEY, JSON.stringify(h.slice(-30))); } catch (e) {} }
  function history() {
    return $$('#aiChat .ai-msg').map(function (d) {
      return { role: d.classList.contains('user') ? 'user' : 'assistant', text: d.textContent };
    });
  }

  function showQuote() {
    var q = null;
    try { q = JSON.parse(localStorage.getItem(QUOTE_KEY) || 'null'); } catch (e) {}
    $('#aiQuote').innerHTML = q ? '已引用《' + esc(q.title) + '》· ' + q.text.length + ' 字（进系统提示词，不改你的输入）' : '未引用素材；需要公文风格时，可去「公文写作素材库」选一篇引用。';
  }
  function systemPrompt() {
    var v = $('#aiSystem').value, base = '';
    if (v === 'gov') base = '你是党政机关公文写作助手。严格遵循 GB/T 9704-2012：序号一、（一）1.（1）；语言庄重严谨，避免口语化和空泛套话；先给可用大纲，再给全文；结尾按文种规范（请示“妥否，请批复”、报告“以上报告，请审阅”、通知“特此通知”）。写作前参考用户提供的素材结构、措辞和开头结尾模式。';
    else if (v === 'polish') base = '你是政务材料润色助手。保留原意、事实、数字和固定政治表述，只优化结构、句式和节奏；不要杜撰数据，不要删掉关键信息。';
    else if (v === 'image') base = '你是图片生成提示词助手。把用户需求改写成清晰、可执行的中文/英文提示词，说明主体、构图、风格、光线、画面比例和需要避免出现的内容。';
    else base = '你是有帮助的中文助手，回答直接、准确、结构清楚。';
    var q = null;
    try { q = JSON.parse(localStorage.getItem(QUOTE_KEY) || 'null'); } catch (e) {}
    if (q && q.text) base += '\n\n【参考素材】《' + q.title + '》\n' + q.text.slice(0, 10000);
    return base;
  }

  function send() {
    if (busy) { toast('正在回复，请稍候'); return; }
    var text = $('#aiInput').value;
    if (!text) { toast('请输入内容'); return; }
    if (!selected) { toast('请先选一个模型'); return; }
    if (activeCat === 'image') { generateImage(text); return; }
    if (!token()) { status('请先在下方「魔搭设置」填写 Access Token（只存本机）'); toast('请先填写魔搭 Token'); return; }
    addMsg('user', text, true);
    $('#aiInput').value = '';
    var h = history(); h.push({ role: 'user', text: text }); saveHistory(h);
    busy = true; $('#aiSend').disabled = true;
    var bot = addMsg('assistant', '正在思考…');
    var messages = [{ role: 'system', content: systemPrompt() }].concat(h.map(function (m) { return { role: m.role, content: m.text }; }));
    status('正在请求 ' + selected + ' …');
    fetch(API + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token() },
      body: JSON.stringify({ model: selected, messages: messages, stream: true, temperature: 0.6 })
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error(httpErr(r.status, t)); });
      if (!r.body) throw new Error('浏览器不支持流式读取');
      return streamChat(r.body, bot);
    }).then(function (full) {
      bot.textContent = full || '（模型未返回内容）';
      var all = history(); all.push({ role: 'assistant', text: bot.textContent }); saveHistory(all);
      status('回复完成：' + selected);
    }).catch(function (e) {
      bot.textContent = '请求失败：' + e.message;
      status('请求失败：' + e.message);
    }).then(function () { busy = false; $('#aiSend').disabled = false; });
  }

  function httpErr(code, t) {
    var s = String(t || '').slice(0, 180);
    if (code === 401 || code === 403) return 'Token 无效或无权限（请检查 ms-... 是否正确）';
    if (code === 429) return '触发限流或魔粒不足，稍后再试';
    return 'HTTP ' + code + ' ' + s;
  }
  function streamChat(body, bot) {
    var reader = body.getReader(), dec = new TextDecoder('utf-8'), buf = '', full = '';
    function step() {
      return reader.read().then(function (r) {
        if (r.done) return full;
        buf += dec.decode(r.value, { stream: true });
        var parts = buf.split(/\n\n/); buf = parts.pop() || '';
        parts.forEach(function (p) {
          p.split(/\n/).forEach(function (line) {
            if (!/^data:/.test(line)) return;
            var d = line.replace(/^data:\s*/, '');
            if (d === '[DONE]') return;
            try {
              var j = JSON.parse(d), delta = j.choices && j.choices[0] && (j.choices[0].delta || {}).content;
              if (delta) { full += delta; bot.textContent = full; $('#aiChat').scrollTop = $('#aiChat').scrollHeight; }
            } catch (e) {}
          });
        });
        return step();
      });
    }
    return step();
  }

  function generateImage(prompt) {
    if (!proxyOK) { status('图片生成需要云端同源代理；当前是纯静态版。文本模型可直接用。'); toast('当前版本不支持图片生成直连'); return; }
    if (!token()) { status('请先填写魔搭 Access Token'); toast('请先填写魔搭 Token'); return; }
    addMsg('user', prompt, true);
    $('#aiInput').value = '';
    var bot = addMsg('assistant', '正在提交生图任务…');
    busy = true; $('#aiSend').disabled = true;
    var H = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token(), 'X-ModelScope-Async-Mode': 'true' };
    fetch('msapi/v1/images/generations', {
      method: 'POST', headers: H,
      body: JSON.stringify({ model: selected, prompt: prompt })
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error(httpErr(r.status, t)); });
      return r.json();
    }).then(function (d) {
      if (!d.task_id) throw new Error('未拿到 task_id');
      bot.textContent = '生图任务已提交，正在生成…';
      return pollImage(d.task_id, bot);
    }).then(function (url) {
      bot.innerHTML = '<div>已生成：</div><img class="ai-img" src="' + esc(url) + '" alt="生成图片" />';
      status('图片生成完成：' + selected);
    }).catch(function (e) {
      bot.textContent = '生图失败：' + e.message;
      status('生图失败：' + e.message);
    }).then(function () { busy = false; $('#aiSend').disabled = false; });
  }
  function pollImage(id, bot) {
    var tries = 0;
    function once() {
      return fetch('msapi/v1/tasks/' + encodeURIComponent(id), {
        headers: { 'Authorization': 'Bearer ' + token(), 'X-ModelScope-Task-Type': 'image_generation' }
      }).then(function (r) {
        if (!r.ok) throw new Error('任务查询失败 HTTP ' + r.status);
        return r.json();
      }).then(function (d) {
        tries++;
        if (d.task_status === 'SUCCEED') return (d.output_images || [])[0];
        if (d.task_status === 'FAILED') throw new Error('上游生图失败');
        if (tries > 24) throw new Error('生图超时，请稍后重试');
        bot.textContent = '正在生成…（' + tries + '）';
        return new Promise(function (res) { setTimeout(res, 4000); }).then(once);
      });
    }
    return once();
  }

  window.TQNativeAI = { render: render, onShow: showQuote };
})();
