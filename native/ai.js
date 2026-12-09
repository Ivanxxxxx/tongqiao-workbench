/* 统侨科工作台 · AI 助手 v2（魔搭 ModelScope）
 * 布局重做：顶部横排分类 + 模型分页（每页 8 个，不再长列表）+ 克制配色（不写死颜色，全走主题令牌）。
 * 魔粒余额：优先同源 /msapi/balance（云端服务端 Token，用户免填），失败则用本机 Token 直连官方接口。
 * 文本对话：有本机 Token 直连官方流式；无本机 Token 但有云端代理时走 /msapi/v1/chat/completions（服务端 Token）。
 * 用户输入原样作为 user content，不改一字；公文素材只进 system prompt。
 */
(function () {
  'use strict';
  var root = null, toast = null;
  var MODELS = [], activeCat = 'gov', selected = '', busy = false;
  var proxyOK = false, modelTime = 0, modelPage = 0, balance = null;
  var PAGE = 8;

  var TOKEN_KEY = 'tq_ms_token', MODEL_KEY = 'tq_ms_models_cache', HIST_KEY = 'tq_ai_history', QUOTE_KEY = 'tq_ai_quote';
  var API = 'https://api-inference.modelscope.cn/v1';
  var BAL_URL = 'https://www.modelscope.cn/openapi/v1/magicubes/balance';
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
  // 云端网关要求分享码：所有同源接口请求都要带上，否则返回「链接不完整」
  function msApi(p) {
    var sc = '';
    try { sc = new URLSearchParams(location.search).get('sharecode') || ''; } catch (e) {}
    var sep = p.indexOf('?') >= 0 ? '&' : '?';
    return 'msapi/' + p + (sc ? sep + 'sharecode=' + encodeURIComponent(sc) : '');
  }
  // 统一请求：自动带分享码与 Token 头。Token 只存在浏览器，服务端每次请求都用它。
  function msFetch(p, opts) {
    opts = opts || {};
    var h = opts.headers || {};
    var v = token();
    if (v) h['X-MS-Token'] = v;
    opts.headers = h;
    return fetch(msApi(p), opts);
  }

  function isCode(id) { return /code|coder|sql|program/i.test(id); }
  function isImage(id) { return /image|flux|diffusion|kolors|seedream|z-image|h3-image|edit/i.test(id); }
  function isVision(id) { return /vl|vision|multimodal|image-text|internvl/i.test(id) && !isImage(id); }
  function isGov(id) { return !isCode(id) && !isImage(id) && !isVision(id) && /qwen|glm|deepseek|ernie|minimax|kimi|step|intern|longcat|nex|compass|xing|med/i.test(id); }
  function isChat(id) { return !isCode(id) && !isImage(id) && !isVision(id); }

  function render(host, ctx) {
    root = host; toast = (ctx && ctx.toast) || function () {};
    root.innerHTML =
      '<div class="cv-hero">' +
        '<div class="cv-hero-main"><div class="ot-kicker">AI 助手 · 魔搭</div><h2>选模型，直接对话</h2>' +
        '<p>输入什么就发什么，一字不改。公文素材只作参考进系统提示词，不改你的输入。</p></div>' +
        '<div class="cv-hero-side">' +
          '<div class="ai-mbalance" id="aiBalance"><span class="ai-dot"></span><span class="ai-bal-label">魔粒余额</span>' +
          '<b id="aiBalNum">—</b><span class="ai-bal-unit" id="aiBalUnit">加载中</span></div>' +
          '<div class="ai-ck"><span class="ai-ck-state" id="aiCkState">签到状态读取中…</span>' +
          '<button class="ai-ck-btn" id="aiCkBtn">立即签到</button></div>' +
          '<div class="cv-hero-meta"><span id="aiBadge">模型加载中…</span><button class="ai-link" id="aiRefresh" title="实时更新模型">↻ 更新</button></div>' +
        '</div>' +
      '</div>' +
      '<div class="ai-cats" id="aiCats"></div>' +
      '<div class="ai-wrap">' +
        '<aside class="ai-side">' +
          '<div class="ai-side-h"><span>选择模型</span><span class="ai-mini" id="aiModelInfo">—</span></div>' +
          '<div class="ai-search"><input id="aiModelSearch" placeholder="搜索模型 ID / 厂商" /></div>' +
          '<div class="ai-models" id="aiModels"></div>' +
          '<div class="ai-pager" id="aiPager"></div>' +
          '<button class="ot-btn ghost" id="aiRefresh2">↻ 实时更新模型列表</button>' +
        '</aside>' +
        '<section class="ai-main">' +
          '<div class="ai-bar">' +
            '<label class="cv-opt"><span>风格</span><select id="aiSystem">' +
              '<option value="gov">公文写作（GB/T 9704）</option><option value="plain">通用助手</option>' +
              '<option value="polish">材料润色</option><option value="image">图片提示词</option>' +
            '</select></label>' +
            '<button class="ot-btn ghost" id="aiQuoteBtn">引用素材</button>' +
            '<button class="ot-btn ghost" id="aiClearQuote">清除引用</button>' +
          '</div>' +
          '<div class="ai-quote" id="aiQuote"></div>' +
          '<div class="ai-chat" id="aiChat"></div>' +
          '<div class="ai-compose">' +
            '<textarea id="aiInput" rows="2" placeholder="输入你想让模型做的事；你写什么，模型就收到什么。Enter 发送，Shift+Enter 换行。"></textarea>' +
            '<div class="ai-actions"><span class="ai-mini" id="aiChatHint"></span>' +
            '<button class="ot-btn ghost" id="aiClear">清空</button><button class="ot-btn primary" id="aiSend">发送</button></div>' +
          '</div>' +
          '<div class="ai-status" id="aiStatus"></div>' +
          '<details class="ai-settings"><summary>魔搭设置 · Token 只存本机，不同步云端</summary>' +
            '<div class="ai-setrow"><input type="password" id="aiToken" placeholder="粘贴 ModelScope Access Token（ms-...）" />' +
            '<button class="ot-btn ghost" id="aiSaveToken">保存</button></div>' +
            '<div class="ai-mini">云端版已配服务端 Token，可免填直接用；本机直连需填。Token 仅用于本机浏览器请求魔搭，不写入配置、不上传。</div>' +
            '<div class="ai-setrow" style="margin-top:10px"><input type="password" id="aiCookie" placeholder="粘贴整串 Cookie，或只粘 m_session_id 的值，都认" />' +
            '<button class="ot-btn ghost" id="aiSaveCookie">保存</button><button class="ot-btn ghost" id="aiClearCookie">清除</button></div>' +
            '<div class="ai-mini">签到用。魔粒随「带登录态的访问」自动发放，Token 不算登录态。整串或单个值都能自动补全成 m_session_id。只存服务端本机 data 目录，不进仓库、不云同步。Mac Chrome 取法：⌥⌘E 开 Network → ⌘R 刷新 → 点第一条 www.modelscope.cn → Headers → Request Headers 里 cookie 那行右键 Copy value。</div>' +
          '</details>' +
        '</section>' +
      '</div>';

    $('#aiToken').value = token();
    $('#aiRefresh').onclick = $('#aiRefresh2').onclick = function () { loadModels(true); loadBalance(true); loadCheckin(); };
    $('#aiBalance').onclick = function () { loadBalance(true); };
    $('#aiCkBtn').onclick = runCheckin;
    $('#aiSaveCookie').onclick = saveCookie;
    $('#aiClearCookie').onclick = clearCookie;
    $('#aiSaveToken').onclick = function () {
      var v = $('#aiToken').value.trim();
      try { localStorage.setItem(TOKEN_KEY, v); } catch (e) { toast('保存失败：' + e.message); return; }
      toast('Token 已保存');
      status('Token 已保存，本机浏览器直接可用。');
      loadBalance(true);
      loadCheckin();
    };
    $('#aiModelSearch').oninput = function () { modelPage = 0; drawModels(); };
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
    loadBalance(false);
    msFetch('health').then(function (r) { return r.ok && /json/.test(r.headers.get('content-type') || ''); }).then(function (ok) {
      proxyOK = ok;
      $('#aiChatHint').textContent = ok ? '云端代理就绪' : '本机直连模式';
      status(ok ? '云端代理就绪：文本与图片生成均可直接用。' : '本机直连模式：需填 Token；图片生成需云端代理。');
      loadCheckin();
    }).catch(function () { proxyOK = false; $('#aiChatHint').textContent = '本机直连模式'; loadCheckin(); });
  }

  function loadBalance(force) {
    var box = $('#aiBalNum'), unit = $('#aiBalUnit');
    // 1) 同源代理（云端服务端 Token，用户免填）
    msFetch('balance' + (force ? '?cb=' + Date.now() : '')).then(function (r) {
      if (!r.ok || !/json/.test(r.headers.get('content-type') || '')) throw new Error('no proxy');
      return r.json();
    }).then(function (d) {
      if (!d || !d.data || typeof d.data.available_balance !== 'number') throw new Error('bad data');
      balance = d.data;
      paintBalance();
    }).catch(function () {
      // 2) 本机 Token 直连官方（GitHub Pages 静态版走这里）
      if (!token()) { box.textContent = '—'; unit.textContent = '填 Token 显示'; return; }
      fetch(BAL_URL + '?cb=' + Date.now(), { headers: { 'Authorization': 'Bearer ' + token() } })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (d) {
          if (!d || !d.data || typeof d.data.available_balance !== 'number') throw new Error('bad data');
          balance = d.data; paintBalance();
        }).catch(function (e) { box.textContent = '—'; unit.textContent = '读取失败'; });
    });
  }
  function paintBalance() {
    if (!balance) return;
    $('#aiBalNum').textContent = balance.available_balance;
    $('#aiBalUnit').textContent = '可用' + (balance.frozen_amount ? ' · 冻结 ' + balance.frozen_amount : '');
    $('#aiBalance').classList.toggle('low', balance.available_balance <= 25);
    $('#aiBalance').title = '总余额 ' + balance.total_balance + ' · 可用 ' + balance.available_balance + ' · 冻结 ' + balance.frozen_amount;
  }

  // ---------- 每日签到（服务端带 Cookie 自动跑） ----------
  // 兼容几种粘贴方式：整串 Cookie / 只有 m_session_id 的值 / 带 Cookie: 前缀 / 多行
  function normCookie(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    s = s.replace(/^\s*cookie\s*:\s*/i, '');
    s = s.replace(/^["']+|["']+$/g, '').trim();
    s = s.replace(/[\r\n]+/g, '; ');
    if (s.indexOf(';') < 0 && s.indexOf('=') < 0 && /^[A-Za-z_][\w.-]*\s*:\s*\S+$/.test(s)) {
      s = s.replace(/\s*:\s*/, '=');
    }
    s = s.replace(/;[\s;]+/g, ';').replace(/^;+|;+$/g, '').trim();
    if (!s) return '';
    if (s.indexOf('=') < 0) return 'm_session_id=' + s;
    return s;
  }
  function ckState(text, cls) {
    var s = $('#aiCkState');
    if (s) { s.textContent = text; s.className = 'ai-ck-state' + (cls ? ' ' + cls : ''); }
  }
  function loadCheckin() {
    if (!proxyOK) { ckState('静态版不支持自动签到'); return; }
    msFetch('checkin?cb=' + Date.now()).then(function (r) { return r.json(); }).then(function (d) {
      if (!d || !d.ok) throw new Error('no');
      if (d.balance && typeof d.balance.available_balance === 'number') { balance = d.balance; paintBalance(); }
      if (!d.cookieSet) { ckState('未配置 Cookie，签到不可用'); return; }
      if (d.doneToday) {
        var lb = d.last || {};
        ckState('今日已签到' + (typeof lb.delta === 'number' && lb.delta > 0 ? ' +' + lb.delta : ''), 'ok');
      } else if (d.last && d.last.ok === false) {
        // 上次尝试失败：把真实原因留在界面上，别只说「未签到」
        ckState(d.last.msg || d.last.note || '上次签到未成功，点右侧重试', 'warn');
      } else {
        ckState('今日未签到，点右侧执行', 'warn');
      }
    }).catch(function () { ckState('签到状态读取失败'); });
  }
  function runCheckin() {
    if (!proxyOK) { toast('自动签到需要云端服务版，静态版不支持'); return; }
    var b = $('#aiCkBtn'); if (!b || b.disabled) return;
    b.disabled = true; ckState('正在签到…');
    msFetch('checkin', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cookie: normCookie(($('#aiCookie') || {}).value || '') })
    }).then(function (r) { return r.json(); }).then(function (d) {
      b.disabled = false;
      if (d.balance && typeof d.balance.available_balance === 'number') { balance = d.balance; paintBalance(); }
      if (d.ok) {
        ckState('签到成功' + (typeof d.delta === 'number' && d.delta > 0 ? ' +' + d.delta + ' 魔粒' : '（今日已领过）'), 'ok');
        toast('魔粒签到完成');
      } else if (d.reason === 'no_cookie' || d.reason === 'cookie_invalid') {
        ckState(d.msg || 'Cookie 无效，请重新粘贴', 'warn');
        toast(d.msg || 'Cookie 失效，需要重新粘贴');
      } else {
        ckState(d.msg || d.note || '签到未成功', 'warn');
        toast('签到未成功：' + (d.msg || d.note || d.reason || ''));
      }
    }).catch(function (e) { b.disabled = false; ckState('签到请求失败'); toast('签到失败：' + e.message); });
  }
  function saveCookie() {
    var v = normCookie(($('#aiCookie') || {}).value || '');
    if (!v) { toast('先粘贴 Cookie'); return; }
    msFetch('checkin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cookie: v }) })
      .then(function (r) { return r.json(); }).then(function (d) {
        if (d.balance && typeof d.balance.available_balance === 'number') { balance = d.balance; paintBalance(); }
        if (d.ok) {
          ckState('签到成功' + (d.delta > 0 ? ' +' + d.delta + ' 魔粒' : '（今日已领过）'), 'ok');
          toast('Cookie 已保存，今日签到完成');
        } else {
          ckState(d.msg || 'Cookie 可能已失效', 'warn');
          toast(d.msg || 'Cookie 无效');
        }
        if ($('#aiCookie')) $('#aiCookie').value = '';
      }).catch(function (e) { toast('保存失败：' + e.message); });
  }
  function clearCookie() {
    msFetch('checkin/clear', { method: 'POST' }).then(function () { ckState('未配置 Cookie，签到不可用'); toast('已清除 Cookie 与签到记录'); });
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
    $('#aiModelInfo').textContent = (modelTime ? '更新 ' + new Date(modelTime).toLocaleDateString('zh-CN') : '缓存');
    drawCats(); drawModels();
    if (msg) status(msg);
  }

  function drawCats() {
    $('#aiCats').innerHTML = CATS.map(function (c) {
      var n = MODELS.filter(function (m) { return c.pick(m.id); }).length + (c.id === 'image' ? AIGC.length : 0);
      return '<button class="ai-cat' + (activeCat === c.id ? ' on' : '') + '" data-cat="' + c.id + '" title="' + esc(c.tip) + '">' +
        '<span class="ai-cat-name">' + esc(c.name) + '</span><span class="ai-cat-n">' + n + '</span></button>';
    }).join('');
    $$('#aiCats .ai-cat').forEach(function (b) {
      b.onclick = function () { activeCat = b.getAttribute('data-cat'); modelPage = 0; drawCats(); drawModels(); };
    });
  }
  function pool() {
    var cat = CATS.filter(function (c) { return c.id === activeCat; })[0] || CATS[0];
    var arr = MODELS.filter(function (m) { return cat.pick(m.id); });
    // 图片生成分类：官方生图模型置顶，进入即可选，不用翻页找
    if (activeCat === 'image') arr = AIGC.concat(arr);
    else if (activeCat === 'all') arr = arr.concat(AIGC);
    var kw = ($('#aiModelSearch') && $('#aiModelSearch').value || '').trim().toLowerCase();
    if (kw) arr = arr.filter(function (m) { return m.id.toLowerCase().indexOf(kw) >= 0 || (m.note || '').indexOf(kw) >= 0; });
    return arr;
  }
  function drawModels() {
    var arr = pool(), pages = Math.max(1, Math.ceil(arr.length / PAGE));
    if (modelPage >= pages) modelPage = pages - 1;
    var slice = arr.slice(modelPage * PAGE, modelPage * PAGE + PAGE);
    $('#aiModels').innerHTML = slice.length ? slice.map(function (m) {
      var reco = RECO[m.id] ? '<span class="ai-reco">推荐</span>' : '';
      return '<button class="ai-model' + (m.id === selected ? ' on' : '') + '" data-id="' + esc(m.id) + '">' +
        '<span class="ai-model-name">' + esc(m.id) + reco + '</span>' +
        '<span class="ai-model-sub">' + esc(m.note || m.owned_by || '魔搭推理') + '</span></button>';
    }).join('') : '<div class="gd-empty">这个分类没有模型，换个关键词或分类试试。</div>';
    $$('#aiModels .ai-model').forEach(function (b) {
      b.onclick = function () {
        selected = b.getAttribute('data-id'); drawModels();
        status('已选模型：' + selected);
      };
    });
    $('#aiPager').innerHTML = '<button class="ai-pg" id="aiPgPrev"' + (modelPage <= 0 ? ' disabled' : '') + '>‹ 上页</button>' +
      '<span class="ai-pgnum">' + (modelPage + 1) + ' / ' + pages + '</span>' +
      '<button class="ai-pg" id="aiPgNext"' + (modelPage >= pages - 1 ? ' disabled' : '') + '>下页 ›</button>';
    $('#aiPgPrev').onclick = function () { if (modelPage > 0) { modelPage--; drawModels(); } };
    $('#aiPgNext').onclick = function () { if (modelPage < pages - 1) { modelPage++; drawModels(); } };
  }

  function addMsg(role, text, html) {
    var d = document.createElement('div');
    d.className = 'ai-msg ' + (role === 'user' ? 'user' : 'bot');
    var tag = document.createElement('span');
    tag.className = 'ai-msg-tag';
    tag.textContent = role === 'user' ? '我' : 'AI';
    var body = document.createElement('div');
    body.className = 'ai-msg-body';
    if (html) body.innerHTML = text; else body.textContent = text;
    d.appendChild(tag); d.appendChild(body);
    $('#aiChat').appendChild(d);
    $('#aiChat').scrollTop = $('#aiChat').scrollHeight;
    return body;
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
      return { role: d.classList.contains('user') ? 'user' : 'assistant', text: d.querySelector('.ai-msg-body').textContent };
    });
  }

  function showQuote() {
    var q = null;
    try { q = JSON.parse(localStorage.getItem(QUOTE_KEY) || 'null'); } catch (e) {}
    $('#aiQuote').innerHTML = q
      ? '<span class="ai-quote-on">已引用</span>《' + esc(q.title) + '》· ' + q.text.length + ' 字（进系统提示词，不改你的输入）'
      : '<span class="ai-quote-off">未引用素材</span> · 写公文时可从「公文写作」工具引用范文作风格参考。';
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
    addMsg('user', text, true);
    $('#aiInput').value = '';
    var h = history(); h.push({ role: 'user', text: text }); saveHistory(h);
    busy = true; $('#aiSend').disabled = true;
    var bot = addMsg('assistant', '正在思考…');
    var messages = [{ role: 'system', content: systemPrompt() }].concat(h.map(function (m) { return { role: m.role, content: m.text }; }));
    var bodyStr = JSON.stringify({ model: selected, messages: messages, stream: true, temperature: 0.6 });
    var url = API + '/chat/completions', headers = { 'Content-Type': 'application/json' };
    if (token()) headers['Authorization'] = 'Bearer ' + token();
    else if (proxyOK) url = msApi('v1/chat/completions');
    else { bot.textContent = '请先填写魔搭 Token，或使用云端版（已配服务端 Token）。'; busy = false; $('#aiSend').disabled = false; return; }
    status('正在请求 ' + selected + ' …');
    fetch(url, { method: 'POST', headers: headers, body: bodyStr }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error(httpErr(r.status, t)); });
      if (!r.body) throw new Error('浏览器不支持流式读取');
      return streamChat(r.body, bot);
    }).then(function (full) {
      bot.textContent = full || '（模型未返回内容）';
      var all = history(); all.push({ role: 'assistant', text: bot.textContent }); saveHistory(all);
      status('回复完成：' + selected); loadBalance(true);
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
    msFetch('v1/images/generations', {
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
      status('图片生成完成：' + selected); loadBalance(true);
    }).catch(function (e) {
      bot.textContent = '生图失败：' + e.message;
      status('生图失败：' + e.message);
    }).then(function () { busy = false; $('#aiSend').disabled = false; });
  }
  function pollImage(id, bot) {
    var tries = 0;
    function once() {
      return msFetch('v1/tasks/' + encodeURIComponent(id), {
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
