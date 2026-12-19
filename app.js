/* 统侨科工作台 · 核心逻辑
 * 个性化配置本机 localStorage 优先渲染，并由 cloud.js 自动同步到应用专属云数据库（跨设备可用）。
 * 云端不可用时静默降级为纯本地，不影响使用。
 * 功能原生融入：模块在本应用内切换显示，不做外链跳转。
 */
(function () {
  'use strict';

  // ---------- 视觉风格 ----------
  // 每套风格不只是换色：圆角/阴影/边框粗细/头图造型/导航形状/标题字体/间距 全都不同
  // sw = [页面底色, 描边色, 主色, 预览圆角] 用于风格卡缩略图
  var THEMES = [
    { id: 'sakura',   name: '樱花粉', desc: '圆润柔和 · 大圆角泡泡',   brand: '#e0789f', sw: ['#fdf7fa', '#f3e1ea', '#e0789f', 8] },
    { id: 'cream',    name: '奶油黄', desc: '温暖北欧 · 米色头图',     brand: '#d9915c', sw: ['#fdf9f3', '#ecdec7', '#d9915c', 6] },
    { id: 'mint',     name: '薄荷绿', desc: '清爽 SaaS · 圆点图标',    brand: '#4fa383', sw: ['#f4faf7', '#d6eade', '#4fa383', 5] },
    { id: 'blue',     name: '雾霾蓝', desc: '企业仪表盘 · 方正描边',   brand: '#5b86bd', sw: ['#f2f5f9', '#d3dfec', '#4a7bb5', 2] },
    { id: 'lavender', name: '薰衣草', desc: '梦幻大气 · 超大圆角厚影', brand: '#8b6fc0', sw: ['#f9f7fd', '#e6ddf3', '#8b6fc0', 10] },
    { id: 'sunset',   name: '落日橘', desc: '大胆渐变 · 高饱和活力',   brand: '#f4704f', sw: ['#fff8f4', '#fadccc', '#e8547e', 9] },
    { id: 'forest',   name: '松林绿', desc: '大地色系 · 沉静自然',     brand: '#6a8f5e', sw: ['#f5f6f1', '#dfe5d5', '#3d5741', 8] },
    { id: 'mono',     name: '墨白',   desc: '极简编辑 · 硬边框无阴影', brand: '#181818', sw: ['#ffffff', '#1f1f1f', '#181818', 0] },
    { id: 'ink',      name: '墨韵',   desc: '新中式 · 米纸衬线宋体',   brand: '#9e3b32', sw: ['#fbf7ef', '#e5dac5', '#9e3b32', 1] },
    { id: 'night',    name: '暗夜黑', desc: '深色护眼 · 夜间不刺眼',   brand: '#d98aae', sw: ['#1b1820', '#3f3749', '#d98aae', 7] }
  ];

  // ---------- 默认数据 ----------
  var DEFAULT_TOOLS = [
    { id: 'overtime', name: '加班统计与补贴核算', cat: '业务工具', desc: '录入加班、自动算补贴、按统侨模板导出公示表与发放表 Excel', icon: '⏱', color: '#2f6fed', type: 'native', native: 'overtime', path: '', group: '常用工具', show: true, pinned: true },
    { id: 'seating', name: '宴席排座', cat: '业务工具', desc: '名单导入、四种场景一键排位、导出 PNG 与座位清单 Excel', icon: '🍽', color: '#0d9488', type: 'module', path: 'modules/seating/index.html', group: '常用工具', show: true, pinned: true },
    { id: 'pdf', name: '格式转换', cat: '效率工具', desc: 'PDF 与 Word / PPT / 图片互转，本机处理不上传', icon: '转', color: '#8b6fc0', type: 'native', native: 'pdf', path: '', group: '常用工具', show: true, pinned: true },
    { id: 'ai', name: 'AI 助手', cat: 'AI 工具', desc: '接魔搭实时模型列表，分类选模型，对话写公文/改材料/生图', icon: '✦', color: '#d946a6', type: 'native', native: 'ai', path: '', group: '常用工具', show: true, pinned: true },
    { id: 'govdoc', name: '公文写作', cat: 'AI 工具', desc: '内置68条写作提示词+对话式写作，一键生成规范公文，可导出 Word', icon: '文', color: '#c65b85', type: 'native', native: 'govdoc', path: '', group: '常用工具', show: true, pinned: false },
    { id: 'lottery', name: '选号参考', cat: '生活工具', desc: '大乐透/双色球本年开奖分布、冷热遗漏、多策略一键推荐，可选命理八字', icon: '彩', color: '#e0913a', type: 'native', native: 'lottery', path: '', group: '常用工具', show: true, pinned: false },
    { id: 'famfin', name: '家庭账本', cat: '生活工具', desc: '家庭年度预算+日常记账：总览/明细/分类预算/收支报表/账户，CSV导入导出', icon: '账', color: '#3f9e78', type: 'native', native: 'famfin', path: '', group: '常用工具', show: true, pinned: false }
  ];
  // 老配置升级：v9 的加班是 iframe、没有 PDF 工具；首次加载时原地迁移，不丢用户排序
  function migrateTools(list) {
    if (!Array.isArray(list)) list = JSON.parse(JSON.stringify(DEFAULT_TOOLS));
    var byId = {};
    list.forEach(function (t) { if (t && t.id) byId[t.id] = t; });
    if (byId.overtime) { byId.overtime.type = 'native'; byId.overtime.native = 'overtime'; byId.overtime.path = ''; }
    if (!byId.pdf) list.push(JSON.parse(JSON.stringify(DEFAULT_TOOLS[2])));
    if (!byId.ai) list.push(JSON.parse(JSON.stringify(DEFAULT_TOOLS[3])));
    if (!byId.govdoc) list.push(JSON.parse(JSON.stringify(DEFAULT_TOOLS[4])));
    if (!byId.lottery) list.push(JSON.parse(JSON.stringify(DEFAULT_TOOLS[5])));
    if (!byId.famfin) list.push(JSON.parse(JSON.stringify(DEFAULT_TOOLS[6])));
    // v49：提示词库已并入公文写作，老配置里残留的独立入口移除
    list = list.filter(function (t) { return !t || t.id !== 'promptlib'; });
    return list;
  }
  // 首页卡片布局：order=顺序（结算卡默认放最后），size=宽度(4/6/8/12栅格)，hidden=隐藏
  var DEFAULT_CARDS = {
    order: ['calendar', 'note', 'todo', 'otsettle'],
    size: { calendar: 8, note: 4, todo: 12, otsettle: 12 },
    hidden: {}
  };
  var CARD_NAMES = { calendar: '日历', note: '便签 · 备忘录', todo: '待办 · 备忘', otsettle: '加班结算' };
  var DEFAULT_CFG = {
    theme: 'sakura',
    brand: '#e0789f',
    density: 1,
    siteName: '统侨科工作台',
    greeting: '你好，今天也把事情安排得明明白白。',
    tools: DEFAULT_TOOLS,
    cards: DEFAULT_CARDS,
    todos: [],
    links: [
      { name: ' to be continued（可自行添加）', url: '#' }
    ],
    contacts: [],
    note: '',
    schedule: []          // 工作日程：{id,date,time,type,title,note,done}，随 cfg 一起云同步
  };
  // 卡片布局迁移：补齐 order/size/hidden，保证老用户升级后结算卡自动后置
  function migrateCards(c) {
    var d = JSON.parse(JSON.stringify(DEFAULT_CARDS));
    if (!c || typeof c !== 'object') return d;
    if (!Array.isArray(c.order) || !c.order.length) c.order = d.order;
    // 旧版可能没有结算卡，补进顺序末尾
    Object.keys(d.size).forEach(function (k) { if (c.order.indexOf(k) < 0) c.order.push(k); });
    c.size = c.size || {};
    Object.keys(d.size).forEach(function (k) { if (!c.size[k]) c.size[k] = d.size[k]; });
    c.hidden = c.hidden || {};
    return c;
  }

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
      // 工具迁移：加班原生化 + 新增格式转换
      cfg.tools = migrateTools(cfg.tools);
      if (!Array.isArray(cfg.schedule)) cfg.schedule = [];
      // 卡片布局迁移：补齐顺序/大小/隐藏（结算卡默认后置）
      cfg.cards = migrateCards(cfg.cards);
      // 主题迁移：老版 light/dark/warm/green → 新版风格 id
      var migrate = { light: 'sakura', dark: 'night', warm: 'cream', green: 'mint' };
      if (migrate[cfg.theme]) cfg.theme = migrate[cfg.theme];
      var validTheme = false;
      THEMES.forEach(function (t) { if (t.id === cfg.theme) validTheme = true; });
      if (!validTheme) cfg.theme = 'sakura';
      return cfg;
    } catch (e) { return JSON.parse(JSON.stringify(DEFAULT_CFG)); }
  }
  function save() {
    localStorage.setItem(KEY, JSON.stringify(cfg));
    scheduleCfgPush();
  }
  var cfg = load();

  // ---------- 云服务同步 ----------
  // 水位：每个 slot 最近一次成功同步的时间戳，存本地，用于判断云端是否更新
  var SYNC_PREFIX = 'tq_sync_ts_';
  var cfgPushTimer = null;
  var applyingRemote = false;   // 应用云端数据时避免再次回推
  function localStamp(slot) { try { return parseInt(localStorage.getItem(SYNC_PREFIX + slot) || '0', 10) || 0; } catch (e) { return 0; } }
  function setStamp(slot, ts) { try { localStorage.setItem(SYNC_PREFIX + slot, String(ts)); } catch (e) {} }
  function cloudOn() { return !!(window.TQCloud && TQCloud.enabled()); }

  // 配置变更 → 防抖 400ms 上云
  function scheduleCfgPush() {
    if (applyingRemote || !cloudOn()) return;
    clearTimeout(cfgPushTimer);
    cfgPushTimer = setTimeout(function () {
      var ts = Date.now();
      TQCloud.set('cfg', cfg, ts).then(function (ok) { if (ok) setStamp('cfg', ts); });
    }, 400);
  }

  // 拉取一个 slot，若云端更新则应用并返回 true
  function pullCfg() {
    if (!cloudOn()) return Promise.resolve(false);
    return TQCloud.get('cfg').then(function (r) {
      if (!r || !r.data || typeof r.data !== 'object') return false;
      if (r.ts <= localStamp('cfg')) return false;              // 云端不比本地新
      applyingRemote = true;
      var nc = JSON.parse(JSON.stringify(DEFAULT_CFG));
      Object.keys(r.data).forEach(function (k) { nc[k] = r.data[k]; });
      Object.keys(DEFAULT_CFG).forEach(function (k) { if (nc[k] === undefined) nc[k] = JSON.parse(JSON.stringify(DEFAULT_CFG[k])); });
      nc.tools = migrateTools(nc.tools);
      if (!Array.isArray(nc.schedule)) nc.schedule = [];
      nc.cards = migrateCards(nc.cards);
      cfg = nc;
      localStorage.setItem(KEY, JSON.stringify(cfg));
      setStamp('cfg', r.ts);
      applyingRemote = false;
      return true;
    }).catch(function () { applyingRemote = false; return false; });
  }

  // 加班数据：本机 OT_KEY 的指纹变化即上云；启动时按时间戳拉取
  var otLastSig = '';
  function otSignature() { try { return localStorage.getItem(OT_KEY) || '[]'; } catch (e) { return '[]'; } }
  function pushOvertime() {
    if (!cloudOn()) return;
    var raw = otSignature();
    var ts = Date.now();
    var list; try { list = JSON.parse(raw); } catch (e) { list = []; }
    var norm = normalizeOT(list);
    // 历史重复数据：上云前先归一并写回本机，避免云端继续存重复记录
    if (JSON.stringify(norm) !== JSON.stringify(list)) {
      var s = JSON.stringify(norm);
      try { localStorage.setItem(OT_KEY, s); } catch (e) {}
      otLastSig = s;
      list = norm;
    }
    TQCloud.set('overtime', list, ts).then(function (ok) { if (ok) setStamp('overtime', ts); });
  }
  function pullOvertime() {
    if (!cloudOn()) return Promise.resolve(false);
    return TQCloud.get('overtime').then(function (r) {
      if (!r || !Array.isArray(r.data)) return false;
      var localRaw = otSignature();
      var localList = []; try { localList = JSON.parse(localRaw); } catch (e) {}
      var localHas = Array.isArray(localList) && localList.length > 0;
      // 数据保护：云端是空数组，但本机有记录 → 绝不用空数据覆盖本机。
      // 防止验证脚本/误操作把空数组推上云后反向清空用户真实数据。
      if (r.data.length === 0 && localHas) {
        setStamp('overtime', r.ts);
        pushOvertime();
        return false;
      }
      // 数据恢复：本机为空但云端有数据 → 无条件拉取（不受时间戳限制），
      // 用于从云端恢复被误清空的数据。
      if (r.data.length > 0 && !localHas) {
        var norm1 = JSON.stringify(normalizeOT(r.data));
        localStorage.setItem(OT_KEY, norm1);
        setStamp('overtime', r.ts);
        otLastSig = norm1;
        return true;
      }
      if (r.ts <= localStamp('overtime')) return false;
      var norm2 = JSON.stringify(normalizeOT(r.data));
      localStorage.setItem(OT_KEY, norm2);
      setStamp('overtime', r.ts);
      otLastSig = norm2;
      return true;
    }).catch(function () { return false; });
  }
  // 宴席排座数据（同源 iframe 写入 localStorage）
  var SEAT_KEY = 'banquet-seating-project-v1';
  var seatLastSig = '';
  function seatSignature() { try { return localStorage.getItem(SEAT_KEY) || ''; } catch (e) { return ''; } }
  function pushSeating() {
    if (!cloudOn() || !seatSignature()) return;
    var data; try { data = JSON.parse(seatSignature()); } catch (e) { return; }
    var ts = Date.now();
    TQCloud.set('seating', data, ts).then(function (ok) { if (ok) setStamp('seating', ts); });
  }
  function pullSeating() {
    if (!cloudOn()) return Promise.resolve(false);
    return TQCloud.get('seating').then(function (r) {
      if (!r || !r.data || typeof r.data !== 'object') return false;
      if (r.ts <= localStamp('seating')) return false;
      localStorage.setItem(SEAT_KEY, JSON.stringify(r.data));
      setStamp('seating', r.ts);
      seatLastSig = JSON.stringify(r.data);
      return true;
    }).catch(function () { return false; });
  }
  // 家庭账本数据（预算/流水/账户/分类）：云同步 slot = 'famfin'
  var FAMFIN_KEY = 'tq_famfin_v1';
  var famfinLastSyncSig = '';   // 最近一次与云端一致的本地快照；本地改动后置空表示“待上云”
  var famfinPushTimer = null;
  var famfinFocusAt = 0;
  function famfinSignature() { try { return localStorage.getItem(FAMFIN_KEY) || ''; } catch (e) { return ''; } }
  function pushFamfin() {
    if (!cloudOn()) return;
    clearTimeout(famfinPushTimer); famfinPushTimer = null;
    var raw = famfinSignature();
    if (!raw) return;
    var data; try { data = JSON.parse(raw); } catch (e) { return; }
    if (!data || typeof data !== 'object') return;
    var ts = Date.now();
    TQCloud.set('famfin', data, ts).then(function (ok) {
      if (!ok) return;
      setStamp('famfin', ts);
      if (famfinSignature() === raw) famfinLastSyncSig = raw;
    });
  }
  function scheduleFamfinPush() {
    if (!cloudOn()) return;
    clearTimeout(famfinPushTimer);
    famfinPushTimer = setTimeout(pushFamfin, 350);
  }
  function pullFamfin() {
    if (!cloudOn()) return Promise.resolve(false);
    return TQCloud.get('famfin').then(function (r) {
      if (!r || !r.data || typeof r.data !== 'object') return false;
      var localRaw = famfinSignature();
      // 本机有尚未上云的改动 → 以本机为准，别把新改动冲掉
      if (localRaw && localRaw !== famfinLastSyncSig) { scheduleFamfinPush(); return false; }
      // 本机没有账本数据（换了电脑/浏览器或清了缓存）→ 无条件用云端恢复，不看时间戳
      if (!localRaw) {
        var s0 = JSON.stringify(r.data);
        try { localStorage.setItem(FAMFIN_KEY, s0); } catch (e) { return false; }
        setStamp('famfin', r.ts);
        famfinLastSyncSig = s0;
        return true;
      }
      // 云端有更新 → 覆盖本机
      if (r.ts <= localStamp('famfin')) return false;
      var s1 = JSON.stringify(r.data);
      try { localStorage.setItem(FAMFIN_KEY, s1); } catch (e) { return false; }
      setStamp('famfin', r.ts);
      famfinLastSyncSig = s1;
      return true;
    }).catch(function () { return false; });
  }
  // 其余个人数据：AI 对话 / 公文上传材料 / 自定义提示词 / 加班设置 / 排座素材等，逐 key 上云（slot = 'kv:' + key）
  var KV_EXACT = [
    'tq_ai_history', 'tq_prompts_custom', 'tq_promptlib_picked',
    'tq_gov_uploads', 'tq_gov_picked', 'tq_current_user',
    'tq_settings_%E5%BE%90%E6%A2%A6%E5%8D%8E',
    'banquet-my-assets-v1', 'banquet-panel-collapsed'
  ];
  var KV_PREFIX = ['tq_settings_'];
  var KV_SKIP = ['tq_ms_token', 'tq_ms_models_cache']; // 令牌与模型缓存只留本机，不上云
  var kvSynced = {};   // key -> 最近一次与云端一致的原始字符串
  var kvBusy = {};
  function kvRaw(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function kvSlot(key) { return 'kv:' + key; }
  function kvKeys() {
    var list = KV_EXACT.slice();
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || list.indexOf(k) >= 0 || KV_SKIP.indexOf(k) >= 0) continue;
        for (var j = 0; j < KV_PREFIX.length; j++) {
          if (k.indexOf(KV_PREFIX[j]) === 0) { list.push(k); break; }
        }
      }
    } catch (e) {}
    return list;
  }
  function kvPush(key) {
    if (!cloudOn() || kvBusy[key]) return Promise.resolve(false);
    var raw = kvRaw(key);
    if (raw == null) return Promise.resolve(false);
    kvBusy[key] = true;
    var ts = Date.now();
    return TQCloud.set(kvSlot(key), raw, ts).then(function (ok) {
      kvBusy[key] = false;
      if (!ok) return false;
      setStamp(kvSlot(key), ts);
      if (kvRaw(key) === raw) kvSynced[key] = raw;
      return true;
    }).catch(function () { kvBusy[key] = false; return false; });
  }
  function kvPull(key) {
    if (!cloudOn()) return Promise.resolve(false);
    return TQCloud.get(kvSlot(key)).then(function (r) {
      if (!r || typeof r.data !== 'string') return false;
      var localRaw = kvRaw(key);
      var synced = kvSynced[key] === undefined ? null : kvSynced[key];
      // 本机有尚未上云的改动（含本次打开后新生成的）→ 以本机为准
      if (localRaw != null && localRaw !== synced) { kvPush(key); return false; }
      // 本机没有这份数据（换了电脑/清缓存）→ 无条件用云端恢复，不看时间戳
      if (localRaw == null) {
        try { localStorage.setItem(key, r.data); } catch (e) { return false; }
        setStamp(kvSlot(key), r.ts); kvSynced[key] = r.data;
        return true;
      }
      if (r.ts <= localStamp(kvSlot(key))) return false;
      try { localStorage.setItem(key, r.data); } catch (e) { return false; }
      setStamp(kvSlot(key), r.ts); kvSynced[key] = r.data;
      return true;
    }).catch(function () { return false; });
  }
  function pullKvAll() {
    if (!cloudOn()) return Promise.resolve(false);
    return Promise.all(kvKeys().map(function (k) { return kvPull(k).catch(function () { return false; }); }))
      .then(function (arr) { return arr.some(Boolean); });
  }
  function kvPoll() {
    if (!cloudOn()) return;
    kvKeys().forEach(function (key) {
      var raw = kvRaw(key);
      if (raw == null) return;
      var synced = kvSynced[key];
      if (synced === undefined) {
        kvSynced[key] = raw;
        if (!localStamp(kvSlot(key))) kvPush(key);
        return;
      }
      if (raw !== synced && !kvBusy[key]) kvPush(key);
    });
  }
  function reloadAfterRemote(ot, fam, kv) {
    if (ot) reloadNative('overtime');
    if (fam) reloadNative('famfin');
    if (ot || kv) {
      if (currentFrame && currentFrame.getAttribute('data-id') === 'seating') {
        currentFrame.src = currentFrame.src.split('&sync=')[0] + '&sync=' + Date.now();
      }
    }
    if (kv) {
      reloadNative('ai'); reloadNative('govdoc'); reloadNative('overtime');
    }
  }
  function pullFamfinOnFocus() {
    if (!cloudOn()) return;
    var now = Date.now();
    if (now - famfinFocusAt < 3000) return;
    famfinFocusAt = now;
    Promise.all([pullFamfin(), pullKvAll()]).then(function (arr) {
      var fam = arr[0], kv = arr[1];
      if (!fam && !kv) return;
      reloadAfterRemote(false, fam, kv);
      toast(fam && !kv ? '已从云端同步家庭账本数据' : '已从云端同步最新数据');
    }).catch(function () {});
  }

  // 判断一段加班 JSON 是否"有真实记录"
  function otHasData(raw) { try { var a = JSON.parse(raw); return Array.isArray(a) && a.length > 0; } catch (e) { return false; } }
  function watchLocal() {
    otLastSig = otSignature();
    seatLastSig = seatSignature();
    famfinLastSyncSig = famfinSignature();
    kvKeys().forEach(function (k) { var r = kvRaw(k); if (r != null) kvSynced[k] = r; });
    // 家庭账本每次 save() 都会回调这里（见 native/famfin.js）
    window.__TQ_FAMFIN_CHANGED__ = function () {
      famfinLastSyncSig = '';
      scheduleFamfinPush();
    };
    // 同源 iframe 写入 localStorage 会触发 storage 事件
    window.addEventListener('storage', function (e) {
      if (e.key === OT_KEY && e.newValue !== otLastSig) {
        otLastSig = e.newValue || '[]';
        // 数据保护：变成空数组不自动上云（防止脚本/误清空反向清空云端）
        // 用户主动清空由模块自身调用 pushOvertime() 完成
        if (otHasData(e.newValue || '[]')) pushOvertime();
      }
      if (e.key === SEAT_KEY && e.newValue !== seatLastSig) { seatLastSig = e.newValue || ''; pushSeating(); }
      if (e.key === FAMFIN_KEY) { famfinLastSyncSig = ''; scheduleFamfinPush(); }
      if (e.key && e.newValue != null && kvKeys().indexOf(e.key) >= 0) { kvSynced[e.key] = ''; kvPush(e.key); }
    });
    // 切回页面/标签时拉一次云端，避免两台电脑同时开着时看到旧数据
    window.addEventListener('focus', pullFamfinOnFocus);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) pullFamfinOnFocus(); });
    window.addEventListener('pagehide', function () {
      if (famfinPushTimer) pushFamfin();
      kvKeys().forEach(function (k) {
        var r = kvRaw(k);
        if (r != null && r !== kvSynced[k] && !kvBusy[k]) kvPush(k);
      });
    });
    setInterval(kvPoll, 1000);
    // 兜底轮询：覆盖 storage 事件某些浏览器差异
    setInterval(function () {
      var s = otSignature();
      if (s !== otLastSig) { otLastSig = s; if (otHasData(s)) pushOvertime(); }
      var q = seatSignature(); if (q !== seatLastSig) { seatLastSig = q; pushSeating(); }
    }, 3000);
  }

  function initCloudSync() {
    if (!cloudOn()) return;                       // SDK 未就绪 → 纯本地
    watchLocal();
    pullCfg().then(function (cfgChanged) {
      return pullOvertime().then(function (otChanged) {
        return pullSeating().then(function (seatChanged) {
          return pullFamfin().then(function (famChanged) {
            return pullKvAll().then(function (kvChanged) {
              return { changed: cfgChanged || otChanged || seatChanged || famChanged || kvChanged, ot: otChanged || seatChanged, cfg: cfgChanged, fam: famChanged, kv: kvChanged };
            });
          });
        });
      });
    }).then(function (res) {
      if (res.changed) {
        applyTheme(); route(currentRoute);   // 云端更新后留在当前页，别把人踢回首页
        // 若工具已打开，重载对应视图让模块读到云端最新数据
        if (res.ot || res.kv) {
          if (currentFrame && currentFrame.getAttribute('data-id') === 'seating') {
            currentFrame.src = currentFrame.src.split('&sync=')[0] + '&sync=' + Date.now();
          }
        }
        if (res.ot) reloadNative('overtime');
        if (res.fam) reloadNative('famfin');
        if (res.kv) { reloadNative('ai'); reloadNative('govdoc'); reloadNative('overtime'); }
        toast(res.fam && !res.cfg && !res.ot && !res.kv ? '已从云端同步家庭账本数据' : '已从云端同步最新数据');
      }
      // 首次使用：本地已有数据但云端为空 → 上传建立副本
      if (!localStamp('cfg')) { var ts = Date.now(); TQCloud.set('cfg', cfg, ts).then(function (o) { if (o) setStamp('cfg', ts); }); }
      if (!localStamp('overtime') && JSON.parse(otSignature() || '[]').length) pushOvertime();
      if (!localStamp('seating') && seatSignature()) pushSeating();
      if (!localStamp('famfin') && famfinSignature()) pushFamfin();
      // 其他个人数据：本机已有但云端还没有 → 逐个上传建立副本
      kvKeys().forEach(function (k) {
        if (!localStamp(kvSlot(k))) { var rv = kvRaw(k); if (rv != null) kvPush(k); }
      });
    }).catch(function () {});
  }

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
    pushThemeToTools();
  }
  // 把工作台当前主题的关键颜色推给工具 iframe，让内嵌工具跟随换肤（视觉融合）
  function themeTokens() {
    var cs = getComputedStyle(document.documentElement);
    function v(name, fb) { var x = cs.getPropertyValue(name); return x && x.trim() ? x.trim() : fb; }
    return {
      brand: cfg.brand, brandD: shade(cfg.brand, -22),
      bg: v('--bg', '#fdf7fa'), bgSoft: v('--bg-soft', '#fbeef3'),
      card: v('--card', '#ffffff'), txt: v('--txt', '#4a3540'),
      muted: v('--muted', '#9b8290'), line: v('--line', '#f3e1ea'),
      lineStrong: v('--line-2', '#f8edf2'), radius: v('--radius', '18px'),
      radiusS: v('--radius-s', '13px'), theme: cfg.theme
    };
  }
  function pushThemeToTools() {
    try {
      var msg = { type: 'tq:theme', tokens: themeTokens() };
      $$('#toolFrames iframe').forEach(function (f) {
        try { if (f.contentWindow) f.contentWindow.postMessage(msg, '*'); } catch (e) {}
      });
    } catch (e) {}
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
    // 两个工具合并为一个「工具」入口，不再平铺在导航里
    box.innerHTML = '<button class="nav-item" data-view="home"><span class="ico">' + svgIcon('home') + '</span><span>首页</span></button>' +
      '<button class="nav-item" data-view="tools"><span class="ico">' + svgIcon('grid') + '</span><span>工具</span></button>';
    $$('#nav .nav-item').forEach(function (b) {
      var v = b.getAttribute('data-view');
      b.classList.toggle('active', v === active);
      b.onclick = function () { route(v); };
    });
  }
  // 简易内联图标（国产浏览器兼容，不依赖外部资源）
  function svgIcon(name) {
    var P = {
      home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
      grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'
    };
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">' + (P[name] || P.grid) + '</svg>';
  }

  // ---------- 路由 ----------
  var currentFrame = null;
  var currentRoute = 'home';
  var APP_TITLE = { home: '首页', tools: '工具箱', calendar: '工作日历', contacts: '通讯录', todo: '待办', links: '网址导航', note: '便签', more: '更多' };
  // 底部标签栏的 5 个主入口；其余视图归入“更多”高亮
  var TAB_VIEWS = ['home', 'tools', 'calendar', 'todo', 'more'];
  var MORE_VIEWS = ['contacts', 'links', 'note'];
  function syncShell(view) {
    // App 顶栏标题
    var title = APP_TITLE[view];
    if (!title) {
      var t = cfg.tools.filter(function (x) { return x.id === view; })[0];
      title = t ? t.name : '工作台';
    }
    var at = $('#appBarTitle'); if (at) at.textContent = title;
    // 底部标签激活态：主 Tab 直接高亮；更多页里的视图让“更多”高亮
    var activeTab = view;
    if (MORE_VIEWS.indexOf(view) >= 0) activeTab = 'more';
    $$('#tabBar .tab').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-view') === activeTab);
    });
  }
  function route(view) {
    stopSort();
    currentRoute = view;
    try { sessionStorage.setItem('tq_last_route', view); } catch (e) {}
    var tool = cfg.tools.filter(function (t) { return t.id === view; })[0];
    if (tool) { showTool(tool); return; }   // 内置工具：工作台内部运行
    hideTool();
    renderNav(view);
    syncShell(view);
    if (view === 'home') {
      renderHome();
    } else if (view === 'tools') {
      renderTools();
    } else if (view === 'calendar') {
      renderCalendar();
    } else if (view === 'contacts') {
      renderContacts();
    } else if (view === 'more') {
      renderMore();
    } else if (view === 'todo' || view === 'links' || view === 'note') {
      renderWidget(view);
    }
    $('#content').scrollTop = 0;
    window.scrollTo(0, 0);
  }

  // ---------- 内置工具视图 ----------
  // 原生工具直接跑在工作台里（共用主题/云同步/提示）；宴席排座等编译产物仍用同源 iframe。
  var TOOL_MIN_WIDTH = { seating: 1240 };
  var NATIVE_SCRIPTS = {
    // 加班工具：只先加载模块本体（录入立即可用）；Excel 大库在导出/导入时按需加载，避免每次进入都等 1MB+
    overtime: ['native/overtime.js'],
    pdf: ['vendor/pdf/pdf.min.js', 'vendor/pdf/jspdf.umd.min.js', 'vendor/pdf/docx.umd.js', 'vendor/pdf/mammoth.browser.min.js', 'vendor/pdf/pptxgen.bundle.js', 'vendor/pdf/html2canvas.min.js', 'native/pdf.js'],
    ai: ['native/ai.js'],
    govdoc: ['vendor/pdf/docx.umd.js', 'native/govfmt.js', 'native/govref.js', 'native/promptlib-data.js', 'native/govdoc.js'],
    lottery: ['native/lottery-core.js', 'native/lottery.js'],
    famfin: ['native/famfin-core.js', 'native/famfin.js']
  };
  var nativeHosts = {};
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src + (src.indexOf('?') >= 0 ? '&' : '?') + 'v=60';
      s.onload = function () { res(); }; s.onerror = function () { rej(new Error('加载失败：' + src)); };
      document.head.appendChild(s);
    });
  }
  function loadScripts(seq) {
    return seq.reduce(function (p, src) { return p.then(function () { return loadScript(src); }); }, Promise.resolve());
  }
  function renderNative(id, host) {
    var API_NAME = { overtime: 'TQNativeOvertime', pdf: 'TQNativePdf', ai: 'TQNativeAI', govdoc: 'TQNativeGovDoc', lottery: 'TQNativeLottery', famfin: 'TQFamFin' };
    var api = window[API_NAME[id]];
    if (!api) return;
    host.innerHTML = '';
    api.render(host, {
      toast: toast,
      onChange: function () { if (id === 'overtime') pushOvertime(); }
    });
  }
  function reloadNative(id) {
    var h = nativeHosts[id];
    if (h && h.classList.contains('on')) renderNative(id, h);
  }
  function showTool(tool) {
    document.body.classList.add('tool-mode');
    $('#content').hidden = true;
    var tv = $('#toolView');
    tv.hidden = false;
    $('#toolTitle').textContent = tool.name;
    renderNav('tools');
    var box = $('#toolFrames');
    var target = null, nativeApi = null, isNative = tool.type === 'native' && NATIVE_SCRIPTS[tool.native];
    if (isNative) {
      nativeApi = window[{ overtime: 'TQNativeOvertime', pdf: 'TQNativePdf', ai: 'TQNativeAI', govdoc: 'TQNativeGovDoc', lottery: 'TQNativeLottery', famfin: 'TQFamFin' }[tool.native]];
      target = nativeHosts[tool.id];
      if (!target) {
        target = document.createElement('div');
        target.className = 'tool-native';
        target.setAttribute('data-id', tool.id);
        target.setAttribute('data-native', tool.native);
        box.appendChild(target);
        nativeHosts[tool.id] = target;
        var host = target, nid = tool.native;
        target.innerHTML = '<div class="tool-loading">正在加载' + esc(tool.name) + '…</div>';
        loadScripts(NATIVE_SCRIPTS[nid]).then(function () {
          renderNative(nid, host);
          host.classList.add('loaded');
          fitToolFrame();
        }).catch(function (e) {
          host.innerHTML = '<div class="tool-loading">加载失败：' + esc(e.message) + '<br>请刷新页面重试</div>';
        });
      }
      currentFrame = null;
    } else {
      target = box.querySelector('iframe[data-id="' + tool.id + '"]');
      if (!target) {
        target = document.createElement('iframe');
        target.className = 'tool-frame';
        target.setAttribute('data-id', tool.id);
        target.setAttribute('title', tool.name);
        target.setAttribute('allow', 'clipboard-write; fullscreen');
        target.src = tool.path + (tool.path.indexOf('?') >= 0 ? '&' : '?') + 'v=25';
        target.addEventListener('load', function () { setTimeout(pushThemeToTools, 120); });
        // 窄屏不再强制最小宽度（工具自身已做手机/平板适配），否则手机页面会被撑出横向滚动
        if (TOOL_MIN_WIDTH[tool.id] && window.innerWidth >= TOOL_MIN_WIDTH[tool.id]) {
          target.style.minWidth = TOOL_MIN_WIDTH[tool.id] + 'px';
        } else {
          target.style.minWidth = '';
        }
        box.appendChild(target);
      }
      currentFrame = target;
    }
    $$('#toolFrames > *').forEach(function (x) { x.classList.toggle('on', x === target); });
    if (nativeApi && typeof nativeApi.onShow === 'function') nativeApi.onShow();
    fitToolFrame();
    window.scrollTo(0, 0);
  }
  function hideTool() {
    document.body.classList.remove('tool-mode');
    var tv = $('#toolView');
    if (tv) tv.hidden = true;
    $('#content').hidden = false;
  }
  function fitToolFrame() {
    if (!currentFrame || !currentFrame.classList.contains('on')) return;
    var top = currentFrame.getBoundingClientRect().top;
    // 工具模式下顶部导航已隐藏，iframe 直接铺满剩余视口；桌面最低 640px 保证可用，
    // 手机/横屏矮视口按可用高度来，避免整页被撑破出现双滚动
    var min = window.innerHeight < 700 ? 300 : 640;
    currentFrame.style.height = Math.max(min, window.innerHeight - top - 16) + 'px';
  }
  window.addEventListener('resize', function () { setTimeout(fitToolFrame, 60); });
  if ($('#toolBack')) $('#toolBack').onclick = function () { route('tools'); };

  // ---------- 首页数据：读取加班模块 localStorage（同源共享）----------
  var OT_USER = '徐梦华';
  var OT_KEY = 'tq_entries_' + encodeURIComponent(OT_USER);
  var RATES = { weekday: 15, weekend: 20, holiday: 30 };
  var CAPS = { weekday: 80, weekend: 160, holiday: 240 };
  var TYPE_LABEL = { weekday: '工作日', weekend: '双休日', holiday: '法定节假日' };

  // ---------- 同一天只保留一条加班记录：重复时保留时长最长的那条 ----------
  // 相等时保留先出现的那条（幂等，不来回覆盖）；保留整条原记录（类型/起止/事由/结算状态）
  function normalizeOT(list) {
    if (!Array.isArray(list)) return [];
    var by = {}, order = [];
    list.forEach(function (e) {
      if (!e || !e.date) return;
      var d = String(e.date).slice(0, 10);
      var cur = by[d], h = Number(e.hours) || 0;
      if (!cur) { by[d] = e; order.push(d); }
      else if (h > (Number(cur.hours) || 0)) { by[d] = e; }
    });
    return order.map(function (d) { return by[d]; });
  }
  function readOT() {
    var list = [];
    try { list = JSON.parse(localStorage.getItem(OT_KEY) || '[]'); } catch (e) { list = []; }
    return normalizeOT(list);
  }
  // 历史重复数据：启动即合并落盘（不必等打开工具），保证全站统计口径一致
  function normalizePersistOT() {
    var raw, list;
    try { raw = localStorage.getItem(OT_KEY); } catch (e) { return; }
    try { list = JSON.parse(raw || '[]'); } catch (e) { return; }
    if (!Array.isArray(list)) return;
    var s = JSON.stringify(normalizeOT(list));
    if (s !== JSON.stringify(list)) {
      try { localStorage.setItem(OT_KEY, s); } catch (e) { return; }
      otLastSig = s;
    }
  }
  window.TQNormalizeOvertime = normalizeOT;

  // ---------- 法定节假日（来源：国务院办公厅放假安排通知）----------
  // 2026：国办发明电〔2025〕7号  2027：国办发明电〔2026〕10号
  // holidays = [起, 止, 名称]（放假区间）；workdays = 调休上班日（周末但要上班）
  var HOLIDAY_TABLE = {
    2026: {
      holidays: [
        ['01-01', '01-03', '元旦'], ['02-15', '02-23', '春节'], ['04-04', '04-06', '清明节'],
        ['05-01', '05-05', '劳动节'], ['06-19', '06-21', '端午节'], ['09-25', '09-27', '中秋节'],
        ['10-01', '10-07', '国庆节']
      ],
      workdays: ['01-04', '02-14', '02-28', '05-09', '09-20', '10-10']
    },
    2027: {
      holidays: [
        ['01-01', '01-03', '元旦'], ['02-05', '02-13', '春节'], ['04-03', '04-05', '清明节'],
        ['05-01', '05-05', '劳动节'], ['06-09', '06-09', '端午节'], ['09-15', '09-15', '中秋节'],
        ['10-01', '10-07', '国庆节']
      ],
      workdays: ['01-31', '02-14', '05-08', '09-26', '10-09']
    }
  };
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function dstr(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function mkDate(s) { var p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  var _holidayMap = null;
  function holidayMap() {
    if (_holidayMap) return _holidayMap;
    var map = {};
    Object.keys(HOLIDAY_TABLE).forEach(function (y) {
      var t = HOLIDAY_TABLE[y];
      (t.holidays || []).forEach(function (h) {
        var s = mkDate(y + '-' + h[0]), e = mkDate(y + '-' + h[1]);
        var d = new Date(s.getTime());
        while (d.getTime() <= e.getTime()) {
          map[dstr(d)] = { kind: 'holiday', name: h[2] };
          d.setDate(d.getDate() + 1);
        }
      });
      (t.workdays || []).forEach(function (w) { map[y + '-' + w] = { kind: 'workday', name: '调休上班' }; });
    });
    _holidayMap = map;
    return map;
  }
  // 某月里有加班记录的天数
  function otDays(byDate, y, m) {
    var pre = y + '-' + pad2(m + 1), n = 0;
    Object.keys(byDate).forEach(function (k) { if (k.indexOf(pre) === 0 && byDate[k].hours > 0) n++; });
    return n;
  }
  // 下一个法定节假日（用于首页倒计时）
  function nextHoliday() {
    var t0 = mkDate(dstr(new Date())).getTime();
    var best = null;
    Object.keys(HOLIDAY_TABLE).forEach(function (y) {
      (HOLIDAY_TABLE[y].holidays || []).forEach(function (h) {
        var s = mkDate(y + '-' + h[0]), e = mkDate(y + '-' + h[1]);
        if (e.getTime() < t0) return;              // 已经放完的跳过
        if (!best || s.getTime() < best.s.getTime()) {
          best = { name: h[2], s: s, e: e, days: Math.round((s.getTime() - t0) / 86400000) };
        }
      });
    });
    return best;
  }
  // 头图副标题：节假日倒计时 + 本月加班次数
  // 未结总额（按月口径）：一个月只要有一条未结，整月补贴都算未结
  function unpaidTotal() {
    var list = readOT();
    if (!Array.isArray(list)) return 0;
    var byMonth = {};
    list.forEach(function (e) {
      if (!e) return;
      var m = String(e.date || '').slice(0, 7) || 'unknown';
      var o = byMonth[m] || (byMonth[m] = { settled: true, sub: 0 });
      o.sub += entrySubsidy(e.type, Number(e.hours) || 0);
      if (!e.settled) o.settled = false;
    });
    var sum = 0;
    Object.keys(byMonth).forEach(function (m) { if (!byMonth[m].settled) sum += byMonth[m].sub; });
    return sum;
  }
  function heroSubText(ot, nh) {
    var parts = [];
    if (nh) {
      if (nh.days > 0) parts.push('距' + nh.name + '还有 ' + nh.days + ' 天');
      else if (nh.days === 0) parts.push('今天是' + nh.name);
      else parts.push(nh.name + '假期第 ' + (1 - nh.days) + ' 天');
    }
    parts.push(ot.count ? '本月加班 ' + ot.count + ' 次' : '本月还没有加班记录');
    var up = unpaidTotal();
    if (up > 0) parts.push('未结补贴 ¥' + fmtNum(up));
    return parts.join('　·　');
  }
  function dayInfo(ds) { return holidayMap()[ds] || null; }
  // ---------- 加班类型自动识别（供加班工具调用，复用官方节假日表，口径与日历一致）----------
  // 返回 {type:'holiday|weekend|weekday', label, reason, warn, known}
  // 规则：法定节假日放假区间→法定节假日；调休上班日→工作日；普通周六日→双休日；其余→工作日
  function autoDayType(ds) {
    ds = String(ds || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ds)) return null;
    var info = holidayMap()[ds] || null;
    var d = mkDate(ds);
    var dow = d.getDay();            // 0=周日 6=周六
    var y = +ds.slice(0, 4);
    var known = !!HOLIDAY_TABLE[y];
    var type, label, reason;
    if (info && info.kind === 'holiday') {
      type = 'holiday'; label = '法定节假日';
      reason = ds.slice(5).replace('-', '月') + '日 ' + (info.name || '放假') + ' → 法定节假日（30元/h，封顶240）';
    } else if (info && info.kind === 'workday') {
      type = 'weekday'; label = '工作日';
      reason = ds.slice(5).replace('-', '月') + '日 调休上班 → 按工作日（15元/h，封顶80）';
    } else if (dow === 0 || dow === 6) {
      type = 'weekend'; label = '双休日';
      reason = (dow === 0 ? '周日' : '周六') + ' → 双休日（20元/h，封顶160）';
    } else {
      type = 'weekday'; label = '工作日';
      reason = '周' + '一二三四五'.charAt(dow - 1) + ' → 工作日（15元/h，封顶80）';
    }
    var warn = known ? '' : '（' + y + '年节假日安排未收录，仅按周末判断，请核对）';
    return { type: type, label: label, reason: reason, warn: warn, known: known };
  }
  window.TQAutoDayType = autoDayType;

  // ---------- 通用日期选择器 TQDatePicker ----------
  // 交互约定（全站统一）：单击输入框弹出日历（标出周末/法定节假日/调休上班）；双击进入手动输入。
  // 说明：原生 <input type="date"> 的面板不显示中国法定节假日，也无法统一交互，故统一改为自绘。
  var DP_WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  var _dp = null;

  function dpInit() {
    if (_dp) return _dp;
    var mask = document.createElement('div');
    mask.className = 'dp-mask';
    var panel = document.createElement('div');
    panel.className = 'dp-panel';
    panel.setAttribute('role', 'dialog');
    panel.innerHTML =
      '<div class="dp-head">' +
        '<button type="button" class="dp-nav" data-mv="-1" title="上个月">‹</button>' +
        '<div class="dp-title"></div>' +
        '<button type="button" class="dp-nav" data-mv="1" title="下个月">›</button>' +
      '</div>' +
      '<div class="dp-week">' + DP_WEEK.map(function (w) { return '<span>' + w + '</span>'; }).join('') + '</div>' +
      '<div class="dp-grid"></div>' +
      '<div class="dp-foot"><div class="dp-legend">' +
        '<span><i class="dp-lg wk"></i>周末</span>' +
        '<span><i class="dp-lg hd"></i>法定节假日</span>' +
        '<span><i class="dp-lg mk"></i>调休上班</span>' +
      '</div><div class="dp-btns">' +
        '<button type="button" class="dp-btn" data-act="manual">手输日期</button>' +
        '<button type="button" class="dp-btn primary" data-act="today">今天</button>' +
      '</div></div>';
    document.body.appendChild(mask);
    document.body.appendChild(panel);
    _dp = {
      mask: mask, panel: panel,
      title: panel.querySelector('.dp-title'),
      grid: panel.querySelector('.dp-grid'),
      y: new Date().getFullYear(), m: new Date().getMonth(),
      sel: '', input: null, open: false
    };
    mask.addEventListener('click', dpClose);
    panel.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('[data-d],[data-mv],[data-act]') : null;
      if (!t) return;
      var d = t.getAttribute('data-d');
      if (d) { dpPick(d); return; }
      var mv = t.getAttribute('data-mv');
      if (mv) { dpShift(+mv); return; }
      var act = t.getAttribute('data-act');
      if (act === 'today') dpPick(dstr(new Date()));
      else if (act === 'manual') dpManual(_dp.input);
    });
    document.addEventListener('keydown', function (e) {
      if (!_dp || !_dp.open) return;
      if (e.key === 'Escape') { e.preventDefault(); dpClose(); return; }
      if (!_dp.sel) return;
      var delta = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? -7 : e.key === 'ArrowDown' ? 7 : 0;
      if (delta) {
        e.preventDefault();
        var nd = mkDate(_dp.sel); nd.setDate(nd.getDate() + delta);
        _dp.sel = dstr(nd); _dp.y = nd.getFullYear(); _dp.m = nd.getMonth(); dpRender();
      } else if (e.key === 'Enter') { e.preventDefault(); dpPick(_dp.sel); }
    });
    window.addEventListener('resize', dpPosition);
    window.addEventListener('scroll', function () { if (_dp && _dp.open) dpPosition(); }, true);
    // 点面板外任意处关闭（桌面没有遮罩，靠这条；手机同样适用）
    document.addEventListener('mousedown', function (e) {
      if (!_dp || !_dp.open) return;
      if (_dp.panel.contains(e.target)) return;
      if (_dp.input && _dp.input.contains(e.target)) return;
      dpClose();
    });
    return _dp;
  }

  function dpCellHTML(ds, num, other) {
    var info = dayInfo(ds);
    var dow = mkDate(ds).getDay();
    var cls = 'dp-cell';
    if (other) cls += ' other';
    if (info && info.kind === 'holiday') cls += ' holiday';
    else if (info && info.kind === 'workday') cls += ' makeup';
    else if (dow === 0 || dow === 6) cls += ' weekend';
    if (ds === dstr(new Date())) cls += ' today';
    if (ds === _dp.sel) cls += ' sel';
    var tag = '';
    if (info && info.kind === 'holiday') tag = '<i class="dp-tag rest">休</i>';
    else if (info && info.kind === 'workday') tag = '<i class="dp-tag work">班</i>';
    var tip = ds + ' · ' + (info ? info.name : (dow === 0 ? '周日' : dow === 6 ? '周六' : '工作日'));
    return '<div class="' + cls + '" data-d="' + ds + '" title="' + esc(tip) + '">' +
      '<span class="dp-d">' + num + '</span>' + tag + '</div>';
  }

  function dpRender() {
    if (!_dp) return;
    _dp.title.textContent = _dp.y + ' 年 ' + (_dp.m + 1) + ' 月';
    var first = new Date(_dp.y, _dp.m, 1).getDay();
    var days = new Date(_dp.y, _dp.m + 1, 0).getDate();
    var prevDays = new Date(_dp.y, _dp.m, 0).getDate();
    var cells = [];
    for (var i = first - 1; i >= 0; i--) {
      var pd = prevDays - i;
      cells.push(dpCellHTML(dstr(new Date(_dp.y, _dp.m - 1, pd)), pd, true));
    }
    for (var d = 1; d <= days; d++) {
      cells.push(dpCellHTML(dstr(new Date(_dp.y, _dp.m, d)), d, false));
    }
    var next = 1;
    while (cells.length % 7 !== 0) { cells.push(dpCellHTML(dstr(new Date(_dp.y, _dp.m + 1, next)), next, true)); next++; }
    _dp.grid.innerHTML = cells.join('');
    // 当月节假日提示，让使用者一眼知道哪几天放假
    var hs = monthHolidays(_dp.y, _dp.m);
    if (hs.length && !_dp.panel.querySelector('.dp-holist')) {
      var tipBox = document.createElement('div');
      tipBox.className = 'dp-holist';
      _dp.panel.insertBefore(tipBox, _dp.grid.nextSibling);
    }
    var hb = _dp.panel.querySelector('.dp-holist');
    if (hb) {
      if (hs.length) {
        hb.style.display = '';
        hb.innerHTML = hs.map(function (h) { return '<span>' + esc(h.name || '放假') + ' ' + esc(h.start) + (h.start === h.end ? '' : ' ~ ' + esc(h.end)) + '</span>'; }).join('');
      } else { hb.style.display = 'none'; hb.innerHTML = ''; }
    }
  }

  function dpShift(n) {
    if (!_dp) return;
    _dp.m += n;
    if (_dp.m < 0) { _dp.m = 11; _dp.y--; }
    if (_dp.m > 11) { _dp.m = 0; _dp.y++; }
    dpRender();
  }

  function dpPosition() {
    if (!_dp || !_dp.open) return;
    var sheet = window.innerWidth <= 720;
    _dp.panel.classList.toggle('sheet', sheet);
    _dp.mask.classList.toggle('sheet', sheet);
    if (sheet) { _dp.panel.style.left = ''; _dp.panel.style.top = ''; return; }
    var r = _dp.input.getBoundingClientRect();
    var pw = _dp.panel.offsetWidth || 318, ph = _dp.panel.offsetHeight || 400;
    var left = Math.min(Math.max(8, r.left), window.innerWidth - pw - 8);
    var top = r.bottom + 8;
    if (top + ph > window.innerHeight - 8 && r.top - ph - 8 > 8) top = r.top - ph - 8;
    _dp.panel.style.left = Math.round(left) + 'px';
    _dp.panel.style.top = Math.round(top) + 'px';
  }

  function fireChange(input) {
    var ev;
    try { ev = new Event('input', { bubbles: true }); input.dispatchEvent(ev); } catch (e) {}
    try { ev = new Event('change', { bubbles: true }); input.dispatchEvent(ev); } catch (e) {}
  }

  // 手动输入的容错：2026-12-07 / 2026/12/7 / 20261207 都认
  function normDate(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return '';
    var m = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/);
    if (!m) {
      m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    }
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var probe = new Date(y, mo - 1, d);
    if (probe.getFullYear() !== y || probe.getMonth() !== mo - 1 || probe.getDate() !== d) return null;
    return y + '-' + pad2(mo) + '-' + pad2(d);
  }

  function dpPick(ds) {
    var input = _dp && _dp.input;
    dpClose();
    if (!input || !ds) return;
    dpApply(input, ds);
  }

  function dpApply(input, ds) {
    input.value = ds;
    input.setAttribute('data-dp-last', ds);
    input.setAttribute('readonly', 'readonly');
    input.classList.remove('editing');
    fireChange(input);
  }

  function dpClose() {
    if (!_dp) return;
    _dp.open = false;
    _dp.panel.classList.remove('show');
    _dp.mask.classList.remove('show');
    document.body.classList.remove('dp-lock');
  }

  function dpOpen(input) {
    dpInit();
    if (_dp.open && _dp.input === input) { dpClose(); return; }
    _dp.input = input;
    var v = normDate(input.value);
    var base = v ? mkDate(v) : new Date();
    _dp.y = base.getFullYear(); _dp.m = base.getMonth();
    _dp.sel = v || '';
    _dp.open = true;
    dpRender();
    _dp.panel.classList.add('show');
    _dp.mask.classList.add('show');
    if (window.innerWidth <= 720) document.body.classList.add('dp-lock');
    dpPosition();
  }

  // 双击（或面板「手输日期」）进入编辑态
  function dpManual(input) {
    dpClose();
    if (!input) return;
    input.removeAttribute('readonly');
    input.classList.add('editing');
    try { input.focus(); input.select(); } catch (e) {}
  }

  function attachDatePicker(input, opts) {
    if (!input || input.__dpOn) return input;
    input.__dpOn = true;
    // 原生 date 换成文本：显示口径统一为 YYYY-MM-DD，且能被自绘日历接管
    input.type = 'text';
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('readonly', 'readonly');
    input.classList.add('dp-input');
    if (opts && opts.placeholder) input.placeholder = opts.placeholder;
    var good = normDate(input.value) || '';
    if (good) input.setAttribute('data-dp-last', good);
    var timer = null;
    input.addEventListener('click', function () {
      if (!input.hasAttribute('readonly')) return;   // 编辑态点自身不弹面板
      clearTimeout(timer);
      timer = setTimeout(function () { dpOpen(input); }, 170);
    });
    input.addEventListener('dblclick', function (e) {
      clearTimeout(timer);
      e.preventDefault();
      dpManual(input);
    });
    input.addEventListener('keydown', function (e) {
      if (_dp && _dp.open) return;   // 面板打开时按键交给面板（方向键移动、回车确认、Esc 关闭）
      if (input.hasAttribute('readonly') && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown')) {
        e.preventDefault(); dpOpen(input);
      } else if (e.key === 'Enter' && !input.hasAttribute('readonly')) {
        e.preventDefault(); input.blur();
      } else if (e.key === 'F2' && input.hasAttribute('readonly')) {
        e.preventDefault(); dpManual(input);
      }
    });
    input.addEventListener('blur', function () {
      if (input.hasAttribute('readonly')) return;
      var v = normDate(input.value);
      if (v === null) v = input.getAttribute('data-dp-last') || '';
      input.value = v;
      input.setAttribute('readonly', 'readonly');
      input.classList.remove('editing');
      if (v) input.setAttribute('data-dp-last', v);
      fireChange(input);
    });
    return input;
  }

  window.TQDatePicker = {
    attach: attachDatePicker,
    open: function (input) { if (input) dpOpen(input); },
    close: dpClose,
    manual: dpManual,
    normalize: normDate,
    isAttached: function (input) { return !!(input && input.__dpOn); }
  };
  // 某月内的法定节假日区间（用于日历下方文字提示）
  function monthHolidays(year, month) {
    var t = HOLIDAY_TABLE[year];
    if (!t) return [];
    var pre = year + '-' + pad2(month + 1);
    var out = [];
    (t.holidays || []).forEach(function (h) {
      var s = year + '-' + h[0], e = year + '-' + h[1];
      if (e.slice(0, 7) < pre || s.slice(0, 7) > pre) return;
      var sd = s.slice(0, 7) === pre ? s : pre + '-01';
      var lastDay = new Date(year, month + 1, 0).getDate();
      var ed = e.slice(0, 7) === pre ? e : pre + '-' + pad2(lastDay);
      out.push({ name: h[2], start: sd, end: ed });
    });
    return out;
  }

  // ---------- 工作日程（日期 + 时间 + 分类 + 完成）----------
  var EVENT_TYPES = {
    work: { name: '工作' }, meeting: { name: '会议' }, task: { name: '任务' }, personal: { name: '个人' }
  };
  function eventKind(k) { return EVENT_TYPES[k] ? k : 'work'; }
  function scheduleAll() {
    return (cfg.schedule || []).filter(function (e) { return e && e.date && e.title; });
  }
  var calFilter = 'all', calQuery = '';   // 日程表页的筛选状态（首页不参与）
  function evVisible(e) {
    if (calFilter !== 'all' && eventKind(e.type) !== calFilter) return false;
    if (calQuery && (String(e.title) + ' ' + String(e.note || '')).toLowerCase().indexOf(calQuery) < 0) return false;
    return true;
  }
  function eventsOn(ds, filtered) {
    return scheduleAll().filter(function (e) { return e.date === ds && (!filtered || evVisible(e)); }).sort(function (a, b) {
      return String(a.time || '99:99').localeCompare(String(b.time || '99:99'));
    });
  }
  function monthEvents(prefix, filtered) {
    return scheduleAll().filter(function (e) {
      return String(e.date).indexOf(prefix) === 0 && (!filtered || evVisible(e));
    });
  }
  function evSummary(e) {
    return (e.time ? e.time + ' ' : '') + EVENT_TYPES[eventKind(e.type)].name + ' · ' + e.title;
  }
  // 日程条目 HTML：日历格子里点它可直接打开编辑（不触发当天选中）
  function evChip(e, mini) {
    var k = eventKind(e.type);
    if (mini) return '<i class="evdot ' + k + (e.done ? ' done' : '') + '" title="' + esc(evSummary(e)) + '"></i>';
    return '<span class="cal-ev' + (e.done ? ' done' : '') + '" data-ev="' + esc(e.id) + '">' +
      '<i class="evdot ' + k + '"></i>' +
      (e.time ? '<b>' + esc(e.time) + '</b>' : '<b class="allday">全天</b>') +
      '<em>' + esc(e.title) + '</em></span>';
  }

  // ---------- 日历网格（首页迷你版与整页版共用）----------
  // 图例语义：加班＝品牌色点；工作/会议/任务/个人＝各自分类色点，两者互不混淆
  function calendarGrid(year, month, byDate, mini) {
    var first = new Date(year, month, 1).getDay();
    var days = new Date(year, month + 1, 0).getDate();
    var pre = year + '-' + pad2(month + 1);
    var todayStr = dstr(new Date());
    var html = '<div class="cal-week">' + ['日', '一', '二', '三', '四', '五', '六'].map(function (w) { return '<span>' + w + '</span>'; }).join('') + '</div>';
    html += '<div class="cal-grid' + (mini ? ' mini' : '') + '">';
    for (var i = 0; i < first; i++) html += '<div class="cal-cell empty"></div>';
    for (var d = 1; d <= days; d++) {
      var ds = pre + '-' + pad2(d);
      var dow = new Date(year, month, d).getDay();
      var info = dayInfo(ds);
      var cls = 'cal-cell';
      if (info && info.kind === 'holiday') cls += ' holiday';
      else if (info && info.kind === 'workday') cls += ' makeup';
      else if (dow === 0 || dow === 6) cls += ' weekend';
      if (ds === todayStr) cls += ' today';
      if (ds === selDate) cls += ' selected';
      var ot = byDate[ds];
      var hasOt = ot && ot.hours > 0;
      if (hasOt) cls += ' hasot';
      var evs = eventsOn(ds, !mini);
      if (evs.length) cls += ' hasev';
      var title = ds + (info ? ' · ' + info.name : (dow === 0 || dow === 6 ? ' · 周末' : ''));
      if (hasOt) title += ' · 加班 ' + fmtNum(ot.hours) + ' 小时';
      if (evs.length) title += ' · 日程 ' + evs.map(evSummary).join('；');
      var flags = '';
      if (info && info.kind === 'holiday') flags += '<i class="cal-badge rest">休</i>';
      if (info && info.kind === 'workday') flags += '<i class="cal-badge work">班</i>';
      if (hasOt) flags += mini ? '<i class="cal-otdot"></i>' : '<i class="cal-badge ot">' + fmtNum(ot.hours) + 'h</i>';
      var body = '';
      if (mini) {
        if (evs.length) {
          body = '<span class="cal-evdots">' + evs.slice(0, 3).map(function (e) { return evChip(e, true); }).join('') +
            (evs.length > 3 ? '<i class="evmore">+' + (evs.length - 3) + '</i>' : '') + '</span>';
        }
      } else if (evs.length) {
        body = '<span class="cal-evlist">' + evs.slice(0, 2).map(function (e) { return evChip(e, false); }).join('') +
          (evs.length > 2 ? '<i class="evmore">还有 ' + (evs.length - 2) + ' 项</i>' : '') + '</span>';
      }
      html += '<div class="' + cls + '" data-date="' + ds + '" title="' + esc(title) + '">' +
        '<span class="cal-d">' + d + '</span>' +
        (flags ? '<span class="cal-flags">' + flags + '</span>' : '') + body + '</div>';
    }
    html += '</div>';
    return html;
  }
  function calLegend() {
    return '<div class="cal-legend">' +
      '<span><i class="lg-weekend"></i>周末</span>' +
      '<span><i class="lg-holiday"></i>法定节假日（休）</span>' +
      '<span><i class="lg-makeup"></i>调休上班（班）</span>' +
      '<span><i class="lg-ot"></i>加班</span>' +
      '<span><i class="lg-ev"></i>日程（工作/会议/任务/个人）</span></div>';
  }
  function holistHTML(year, month) {
    var hs = monthHolidays(year, month);
    if (!hs.length) {
      var hasYear = !!HOLIDAY_TABLE[year];
      return '<span class="cal-holist">' + (hasYear ? '本月无法定节假日' : year + ' 年放假安排未收录') + '</span>';
    }
    return '<span class="cal-holist">本月法定节假日：' + hs.map(function (h) {
      return '<b>' + h.name + '</b> ' + h.start.slice(5) + (h.start === h.end ? '' : '–' + h.end.slice(5));
    }).join('　') + '</span>';
  }
  // 按日期聚合全部加班记录
  function groupByDate() {
    var byDate = {};
    readAllOvertime().forEach(function (e) {
      if (!e || !e.date) return;
      if (!byDate[e.date]) byDate[e.date] = { hours: 0, sub: 0, items: [] };
      byDate[e.date].hours += Number(e.hours) || 0;
      byDate[e.date].sub += entrySubsidy(e.type, e.hours);
      byDate[e.date].items.push(e);
    });
    return byDate;
  }

  function fmtNum(n) { var v = Math.round(n * 100) / 100; return v.toLocaleString('zh-CN', { maximumFractionDigits: 2 }); }
  function effHours(h) { h = Number(h) || 0; return h < 1 ? 0 : Math.ceil(h); }
  function entrySubsidy(type, hours) { var h = effHours(hours); return h <= 0 ? 0 : Math.min(h * (RATES[type] || 0), (CAPS[type] || 0)); }
  function readOvertime() {
    var list = readOT();
    var d = new Date();
    var month = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    var mine = list.filter(function (e) { return e && String(e.date || '').slice(0, 7) === month; });
    var s = { month: month, hours: 0, subsidy: 0, count: mine.length, wk: 0, we: 0, ho: 0 };
    mine.forEach(function (e) {
      var h = Number(e.hours) || 0;
      if (e.type === 'weekday') s.wk += h; else if (e.type === 'weekend') s.we += h; else s.ho += h;
      s.hours += h;
      s.subsidy += entrySubsidy(e.type, h);
    });
    s.recent = mine.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).slice(0, 5);
    return s;
  }

  // ---------- 首页加班结算卡（按月）----------
  var otCardMonth = null;
  function thisMonthKey() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  function monthSettleStats(month) {
    var list = readOT();
    var mine = list.filter(function (e) { return e && String(e.date || '').slice(0, 7) === month; });
    var hours = 0, sub = 0;
    mine.forEach(function (e) { var h = Number(e.hours) || 0; hours += h; sub += entrySubsidy(e.type, h); });
    var settled = mine.length > 0 && mine.every(function (e) { return !!e.settled; });
    return { count: mine.length, hours: hours, sub: sub, settled: settled };
  }
  function renderOtCardStats() {
    var inp = $('#otCardMonth'); if (!inp) return;
    var m = otCardMonth || inp.value || thisMonthKey();
    var s = monthSettleStats(m);
    var box = $('#otCardStats');
    if (box) box.innerHTML =
      '<div class="otcs"><b>' + s.count + '</b><i>加班次数</i></div>' +
      '<div class="otcs"><b>' + fmtNum(s.hours) + '</b><i>加班小时</i></div>' +
      '<div class="otcs"><b>¥' + fmtNum(s.sub) + '</b><i>当月补贴</i></div>' +
      '<div class="otcs ' + (s.settled ? 'ok' : 'no') + '"><b>' + (s.settled ? '已结' : '未结') + '</b><i>结算状态</i></div>';
    var btn = $('#otCardSettle');
    if (btn) {
      btn.textContent = s.count ? (s.settled ? '撤销本月结算' : '标记本月已结') : '本月无记录';
      btn.disabled = !s.count;
      btn.className = 'otcard-btn ' + (s.settled ? 'ghost' : 'primary');
    }
    var st = $('#otCardStatus'); if (st) st.textContent = s.count ? (s.settled ? '✓ 已结' : '○ 未结') : '暂无记录';
  }
  function otCardShift(delta) {
    var base = otCardMonth || thisMonthKey();
    var p = base.split('-'), y = +p[0], mo = +p[1] - 1 + delta;
    if (mo < 0) { mo = 11; y--; } if (mo > 11) { mo = 0; y++; }
    otCardMonth = y + '-' + String(mo + 1).padStart(2, '0');
    var inp = $('#otCardMonth'); if (inp) inp.value = otCardMonth;
    renderOtCardStats();
  }
  function otCardSettleToggle() {
    var m = otCardMonth || thisMonthKey();
    var s = monthSettleStats(m);
    if (!s.count) { toast('本月暂无记录'); return; }
    var to = !s.settled;
    var list = readOT();
    list.forEach(function (e) { if (e && String(e.date || '').slice(0, 7) === m) e.settled = to; });
    localStorage.setItem(OT_KEY, JSON.stringify(list));
    pushOvertime();
    reloadNative('overtime');
    renderOtCardStats();
    // 同步刷新头图副标题里的未结提示，不整页重建以免月份跳回本月
    var sub = $('#heroSub'); if (sub) sub.textContent = heroSubText(readOvertime(), nextHoliday());
    toast(to ? '已标记 ' + m + ' 为已结' : '已撤销 ' + m + ' 结算');
  }
  function svg(name) {
    var P = {
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
      coin: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 9.5h4.2a1.8 1.8 0 0 1 0 3.6H9h4.4a1.9 1.9 0 0 1 0 3.8H9"/>',
      list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
      chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
      arrow: '<path d="M9 6l6 6-6 6"/>',
      box: '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/>',
      grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
      note: '<path d="M4 20h4l11-11-4-4L4 16v4z"/><path d="m13.5 6.5 4 4"/>',
      calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
      users: '<path d="M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
      link: '<path d="M10 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.6 1.6"/><path d="M14 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.6-1.6"/>',
      backup: '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
      sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'
    };
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + (P[name] || P.box) + '</svg>';
  }

  // 首页待办卡的行（保持录入顺序，勾选后不跳动；最多显示 9 条）
  function homeTodoRows() {
    var list = cfg.todos || [];
    if (!list.length) return '<div class="todo-col-empty">还没有待办，在下面加一条</div>';
    return list.slice(0, 9).map(function (t, i) {
      return '<div class="todo-item' + (t.done ? ' done' : '') + '">' +
        '<input type="checkbox" data-i="' + i + '"' + (t.done ? ' checked' : '') + '>' +
        '<span class="txt">' + esc(t.text) + '</span>' +
        '<button class="x" data-del="' + i + '" title="删除">✕</button></div>';
    }).join('');
  }

  // ---------- 首页：数据仪表盘 ----------
  function renderHome() {
    var c = $('#content');
    calFilter = 'all'; calQuery = '';   // 回到首页不保留日程表里的筛选
    var d = new Date();
    var week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()];
    var dateStr = d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + week;
    var hour = d.getHours();
    var greet = hour < 6 ? '夜深了，注意休息' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';

    var ot = readOvertime();
    var undone = cfg.todos.filter(function (t) { return !t.done; }).length;
    var noteText = (cfg.note || '').replace(/\s+/g, ' ').trim();
    if (noteText.length > 22) noteText = noteText.slice(0, 22) + '…';

    var nh = nextHoliday();

    var html = '';
    // ===== 顶部：身份条 + 两个关键指标（原 4 张数据卡收敛成 2 个数字，省掉一整排）=====
    html += '<div class="hero"><div class="hero-left">' +
      '<div class="hero-avatar">徐</div>' +
      '<div class="hero-text"><div class="hero-eyebrow" id="heroMeta">' + dateStr + ' · 党群工作部 统侨科</div>' +
      '<h2 id="heroGreet">' + greet + '，徐梦华</h2>' +
      '<p id="heroSub">' + heroSubText(ot, nh) + '</p></div></div>' +
      '<div class="hero-kpi">' +
      '<div class="kpi"><b id="statHoursNum">' + fmtNum(ot.hours) + '</b><i>本月加班 · 小时</i></div>' +
      '<div class="kpi-sep"></div>' +
      '<div class="kpi"><b id="statSubsidyNum">' + fmtNum(ot.subsidy) + '</b><i>本月补贴 · 元</i></div>' +
      '</div></div>';

    // ===== 卡片内容工厂：每张卡返回 HTML，顺序/尺寸/显隐由 cfg.cards 决定 =====
    if (hYear == null) { hYear = d.getFullYear(); hMonth = d.getMonth(); }
    var byDate = groupByDate();
    var cardsHTML = {};

    // 日历
    var hPrefix = hYear + '-' + pad2(hMonth + 1);
    cardsHTML.calendar = '<section class="bento-card" data-card="calendar">' +
      '<div class="bento-head"><h3>日历</h3><span class="count">本月 ' + monthEvents(hPrefix).length + ' 项日程 · ' + otDays(byDate, hYear, hMonth) + ' 天加班</span></div>' +
      '<div class="cal-nav"><button id="hPrev">‹ 上月</button><div class="cal-title" id="hTitle">' + hYear + ' 年 ' + (hMonth + 1) + ' 月</div>' +
      '<button id="hNext">下月 ›</button><button id="hToday" class="cal-today">本月</button></div>' +
      '<div id="homeCalBody">' + calendarGrid(hYear, hMonth, byDate, true) + '</div>' +
      '<div class="cal-footline"><span id="homeCalNote">' + holistHTML(hYear, hMonth) + '</span>' +
      '<span class="cal-tapinfo" id="homeCalTap">点日期看当天安排；红点＝加班，彩色点＝日程</span></div>' +
      '<div class="bento-foot">' + calLegend() +
      '<button class="link-btn" data-view="calendar">日程表 →</button></div></section>';

    // 便签
    cardsHTML.note = '<section class="bento-card note-big" data-card="note">' +
      '<div class="bento-head"><h3>便签 · 备忘录</h3><span class="count" id="noteState"></span></div>' +
      '<textarea id="homeNote" placeholder="随手记：材料截止时间、会议要点、要回的电话、领导交办的事…">' + esc(cfg.note || '') + '</textarea>' +
      '<div class="bento-foot"><button class="link-btn" data-view="note">打开便签页 →</button></div></section>';

    // 待办
    cardsHTML.todo = '<section class="bento-card todo-big" data-card="todo">' +
      '<div class="bento-head"><h3>待办 · 备忘</h3><span class="count" id="todoCount">未完成 ' + undone + ' 项</span><span class="spacer"></span>' +
      '<button class="link-btn" data-view="todo">全部待办 →</button></div>' +
      '<div class="todo-grid" id="homeTodos">' + homeTodoRows() + '</div>' +
      '<div class="inline-add"><input id="homeTodoInput" placeholder="加一条待办，回车即存"><button id="homeTodoAdd">添加</button></div></section>';

    // 加班结算卡（按月切换，整月结算）
    if (!otCardMonth) otCardMonth = thisMonthKey();
    var otc = monthSettleStats(otCardMonth);
    cardsHTML.otsettle = '<section class="bento-card otsettle-card" data-card="otsettle">' +
      '<div class="bento-head"><h3>加班结算</h3><span class="count" id="otCardStatus">' + (otc.count ? (otc.settled ? '✓ 已结' : '○ 未结') : '暂无记录') + '</span>' +
      '<span class="spacer"></span><button class="link-btn" data-view="overtime">去录入 →</button></div>' +
      '<div class="otsettle-top">' +
        '<div class="otsettle-nav"><button id="otCardPrev" title="上个月">‹</button>' +
        '<input id="otCardMonth" type="month" value="' + esc(otCardMonth) + '">' +
        '<button id="otCardNext" title="下个月">›</button><button id="otCardToday" class="cal-today">本月</button></div>' +
        '<button class="otcard-btn ' + (otc.settled ? 'ghost' : 'primary') + '" id="otCardSettle"' + (otc.count ? '' : ' disabled') + '>' +
        (otc.count ? (otc.settled ? '撤销本月结算' : '标记本月已结') : '本月无记录') + '</button></div>' +
      '<div class="otsettle-stats" id="otCardStats">' +
        '<div class="otcs"><b>' + otc.count + '</b><i>加班次数</i></div>' +
        '<div class="otcs"><b>' + fmtNum(otc.hours) + '</b><i>加班小时</i></div>' +
        '<div class="otcs"><b>¥' + fmtNum(otc.sub) + '</b><i>当月补贴</i></div>' +
        '<div class="otcs ' + (otc.settled ? 'ok' : 'no') + '"><b>' + (otc.settled ? '已结' : '未结') + '</b><i>结算状态</i></div>' +
      '</div>' +
      '<div class="otsettle-hint">结算按月进行：标记已结后，该月整月补贴计入已结；未结月份自动汇总到头图「未结算」金额。</div>' +
      '</section>';

    // 按自定义顺序/尺寸拼装（结算卡默认在最后）
    var lay = cfg.cards || DEFAULT_CARDS;
    html += '<div class="home-grid">';
    lay.order.forEach(function (id) {
      if (lay.hidden[id]) return;                       // 用户隐藏的卡不渲染
      if (!cardsHTML[id]) return;
      var sz = parseInt(lay.size[id], 10) || 12;
      html += cardsHTML[id].replace('class="bento-card', 'class="bento-card span' + sz);
    });
    html += '</div>';

    c.innerHTML = html;

    // ---- 加班结算卡交互 ----
    var ocPrev = $('#otCardPrev'), ocNext = $('#otCardNext'), ocToday = $('#otCardToday'), ocMonth = $('#otCardMonth'), ocBtn = $('#otCardSettle');
    if (ocPrev) ocPrev.onclick = function () { otCardShift(-1); };
    if (ocNext) ocNext.onclick = function () { otCardShift(1); };
    if (ocToday) ocToday.onclick = function () { otCardMonth = thisMonthKey(); if (ocMonth) ocMonth.value = otCardMonth; renderOtCardStats(); };
    if (ocMonth) ocMonth.onchange = function () { otCardMonth = this.value || thisMonthKey(); renderOtCardStats(); };
    if (ocBtn) ocBtn.onclick = otCardSettleToggle;

    // 事件绑定：所有带 data-view 的元素统一路由
    $$('[data-view]', c).forEach(function (el) {
      el.onclick = function () { route(el.getAttribute('data-view')); };
    });

    // ---- 首页日历交互（局部刷新，不打断便签输入）----
    function bindHomeCalCells() {
      $$('#homeCalBody .cal-cell[data-date]').forEach(function (cell) {
        cell.onclick = function () {
          var ds = cell.getAttribute('data-date');
          // 选中高亮：先清同组旧选中，再选当前格（局部操作，不整页重绘，便签输入不中断）
          $$('#homeCalBody .cal-cell.selected').forEach(function (x) { x.classList.remove('selected'); });
          cell.classList.add('selected');
          selDate = ds;
          var info = dayInfo(ds);
          var ot2 = groupByDate()[ds];
          var dow = new Date(mkDate(ds)).getDay();
          var parts = [ds.slice(5) + ' ' + ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][dow]];
          if (info) parts.push(info.name);
          else if (dow === 0 || dow === 6) parts.push('周末');
          var evs = eventsOn(ds);
          if (evs.length) parts.push('日程 ' + evs.slice(0, 2).map(evSummary).join('、') + (evs.length > 2 ? ' 等' + evs.length + '项' : ''));
          if (ot2 && ot2.hours > 0) {
            parts.push('加班 ' + fmtNum(ot2.hours) + ' 小时 · ¥' + fmtNum(ot2.sub));
          } else {
            parts.push('没有加班');
          }
          $('#homeCalTap').textContent = parts.join(' · ') + (evs.length ? ' · 点「日程表」编辑' : '');
        };
      });
    }
    function paintHomeCal() {
      var body = $('#homeCalBody'); if (!body) return;
      body.innerHTML = calendarGrid(hYear, hMonth, groupByDate(), true);
      $('#hTitle').textContent = hYear + ' 年 ' + (hMonth + 1) + ' 月';
      $('#homeCalNote').innerHTML = holistHTML(hYear, hMonth);
      $('#homeCalTap').textContent = '点日期看当天安排；红点＝加班，彩色点＝日程';
      bindHomeCalCells();
    }
    bindHomeCalCells();
    if ($('#hPrev')) $('#hPrev').onclick = function () { hMonth--; if (hMonth < 0) { hMonth = 11; hYear--; } paintHomeCal(); };
    if ($('#hNext')) $('#hNext').onclick = function () { hMonth++; if (hMonth > 11) { hMonth = 0; hYear++; } paintHomeCal(); };
    if ($('#hToday')) $('#hToday').onclick = function () { var n = new Date(); hYear = n.getFullYear(); hMonth = n.getMonth(); paintHomeCal(); };

    // ---- 首页便签：边写边存 ----
    var noteTimer;
    if ($('#homeNote')) $('#homeNote').oninput = function () {
      cfg.note = this.value; save();
      var st = $('#noteState'); st.textContent = '已保存';
      clearTimeout(noteTimer);
      noteTimer = setTimeout(function () { st.textContent = ''; }, 1600);
    };

    // ---- 首页待办：勾选 / 删除 / 新增 ----
    $$('#homeTodos input[type=checkbox]').forEach(function (cb) {
      cb.onchange = function () {
        var i = +cb.getAttribute('data-i');
        if (cfg.todos[i]) cfg.todos[i].done = cb.checked;
        save(); renderHome();
      };
    });
    $$('#homeTodos .x').forEach(function (b) {
      b.onclick = function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        cfg.todos.splice(+b.getAttribute('data-del'), 1); save(); renderHome();
      };
    });
    function addHomeTodo() {
      var inp = $('#homeTodoInput');
      var v = (inp.value || '').trim();
      if (!v) return;
      cfg.todos.push({ id: uid(), text: v, done: false });
      save(); renderHome();
      setTimeout(function () { var n = $('#homeTodoInput'); if (n) n.focus(); }, 20);
    }
    if ($('#homeTodoAdd')) $('#homeTodoAdd').onclick = addHomeTodo;
    if ($('#homeTodoInput')) $('#homeTodoInput').onkeydown = function (e) { if (e.key === 'Enter') addHomeTodo(); };
  }

  // ---------- 工具聚合页 ----------
  function renderTools() {
    var c = $('#content');
    var shown = cfg.tools.filter(function (t) { return t.show !== false; });
    var html = '<div class="hero"><div class="hero-left">' +
      '<div class="hero-avatar">工</div>' +
      '<div class="hero-text"><div class="hero-eyebrow">内置工具</div>' +
      '<h2>工具箱</h2><p>工作台自带功能，点开直接在工作台里用，数据自动云同步</p></div></div>' +
      '<div class="hero-stamp">' + shown.length + ' 个工具</div></div>';
    html += '<div class="quick-tools">';
    shown.forEach(function (t, i) {
      var tone = ['qi-blue', 'qi-teal', 'qi-amber', 'qi-purple'][i % 4];
      var iconName = t.id === 'overtime' ? 'clock' : t.id === 'seating' ? 'box' : t.id === 'pdf' ? 'note' : 'grid';
      html += '<button class="quick-item tool-entry" data-view="' + esc(t.id) + '">' +
        '<span class="quick-ico ' + tone + '">' + svg(iconName) + '</span>' +
        '<span class="quick-body"><b>' + esc(t.name) + '</b><i>' + esc(t.desc || '') + '</i></span>' +
        '<span class="quick-arrow">' + svg('arrow') + '</span></button>';
    });
    html += '</div>';
    c.innerHTML = html;
    $$('[data-view]', c).forEach(function (el) {
      el.onclick = function () { route(el.getAttribute('data-view')); };
    });
  }

  // ---------- 更多（移动端聚合页）：放不进底部标签的功能入口 ----------
  function renderMore() {
    var c = $('#content');
    var items = [
      { name: '便签 · 备忘', sub: '随手记事情', ico: 'note', act: 'go', view: 'note' },
      { name: '网址导航', sub: '常用网站收藏', ico: 'link', act: 'go', view: 'links' },
      { name: '通讯录', sub: '联系人速查', ico: 'users', act: 'go', view: 'contacts' },
      { name: '数据备份', sub: '整站打包备份 / 恢复', ico: 'backup', act: 'tab', tab: 'data' },
      { name: '外观主题', sub: '10 套风格切换', ico: 'sliders', act: 'tab', tab: 'theme' },
      { name: '自定义设置', sub: '名称 / 布局 / 工具', ico: 'grid', act: 'tab', tab: 'basic' }
    ];
    var html = '<div class="hero"><div class="hero-left">' +
      '<div class="hero-avatar">···</div>' +
      '<div class="hero-text"><div class="hero-eyebrow">全部功能</div>' +
      '<h2>更多</h2><p>其他功能都在这里，一个不少</p></div></div></div>';
    html += '<div class="more-grid">';
    items.forEach(function (it) {
      html += '<button class="more-item" data-act="' + it.act + '"' + (it.view ? ' data-view="' + it.view + '"' : '') + (it.tab ? ' data-tab="' + it.tab + '"' : '') + '>' +
        '<span class="mi-ico">' + svg(it.ico) + '</span>' +
        '<span><b>' + esc(it.name) + '</b><br><i style="font-size:11px;color:var(--muted);font-weight:400">' + esc(it.sub) + '</i></span></button>';
    });
    html += '</div>';
    c.innerHTML = html;
    $$('.more-item', c).forEach(function (el) {
      el.onclick = function () {
        if (el.getAttribute('data-act') === 'go') route(el.getAttribute('data-view'));
        else openDrawer(el.getAttribute('data-tab'));
      };
    });
  }

  // ---------- 工作日历 ----------
  var calYear, calMonth; // 日历整页当前显示的年月
  var hYear = null, hMonth = null; // 首页日历卡片当前显示的年月
  var selDate = null;   // 日历点选的日期（首页与完整页共用，翻月重绘后保持高亮）
  function readAllOvertime() { return readOT(); }
  function renderCalendar() {
    var c = $('#content');
    var now = new Date();
    if (calYear == null) { calYear = now.getFullYear(); calMonth = now.getMonth(); }
    var byDate = groupByDate();
    var month = calYear + '-' + pad2(calMonth + 1);
    var editingId = null;
    function uid2() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
    function findEv(id) { return scheduleAll().filter(function (e) { return e.id === id; })[0] || null; }
    function dateLabel(ds) {
      var di = dayInfo(ds), dow = new Date(mkDate(ds)).getDay();
      return (di ? di.name : (dow === 0 || dow === 6 ? '周末' : '工作日')) +
        ' · 周' + ['日', '一', '二', '三', '四', '五', '六'][dow];
    }

    // 顶部：日程数量才是这里的主信息（加班统计只在首页看）
    var html = '<div class="hero"><div class="hero-left"><div class="hero-avatar">历</div>' +
      '<div class="hero-text"><div class="hero-eyebrow">工作日历 · 日程表</div><h2>' + calYear + '年' + (calMonth + 1) + '月</h2>' +
      '<p>点日期安排工作、会议和任务；彩色点是日程，红点是加班，两者互不混淆</p></div></div>' +
      '<div class="hero-stamp">本月 ' + monthEvents(month).length + ' 项日程</div></div>';

    // 工具栏：搜索 + 分类筛选 + 新增（与常见日程 App 一致）
    html += '<div class="cal-toolbar">' +
      '<div class="cal-search"><input id="calSearch" placeholder="搜索日程标题或备注" value="' + esc(calQuery) + '"><button id="calSearchClear" title="清空搜索">×</button></div>' +
      '<div class="cal-filters" id="calFilters">' + [['all', '全部'], ['work', '工作'], ['meeting', '会议'], ['task', '任务'], ['personal', '个人']].map(function (p) {
        return '<button class="fchip' + (calFilter === p[0] ? ' on' : '') + '" data-f="' + p[0] + '">' + p[1] + '</button>';
      }).join('') + '</div>' +
      '<button class="btn-primary-sm" id="calAdd">＋ 新增日程</button></div>';

    html += '<div class="cal-card"><div class="cal-nav">' +
      '<button id="calPrev">‹ 上月</button><div class="cal-title">' + calYear + ' 年 ' + (calMonth + 1) + ' 月</div><button id="calNext">下月 ›</button>' +
      '<button id="calToday" class="cal-today">回到本月</button></div>' +
      '<div id="calGridWrap">' + calendarGrid(calYear, calMonth, byDate, false) + '</div>' +
      holistHTML(calYear, calMonth) + calLegend() + '</div>';

    html += '<div class="cal-detail" id="calDetail"></div>';
    html += '<section class="cal-listcard"><div class="bento-head"><h3>本月日程清单</h3><span class="count" id="calListCount"></span></div>' +
      '<div id="calMonthList"></div></section>';

    // 新增/编辑弹窗：手机端从底部升起，桌面端居中
    html += '<div class="ev-mask" id="evMask"><div class="ev-dialog" id="evDialog">' +
      '<div class="ev-dlg-head"><h3 id="evDlgTitle">新增日程</h3><button id="evClose" title="关闭">×</button></div>' +
      '<div class="ev-dlg-body">' +
        '<label><span>日期 *</span><input id="evDate" type="date"></label>' +
        '<label><span>时间 <i>留空为全天</i></span><input id="evTime" type="time" step="60"></label>' +
        '<label><span>分类</span><select id="evType"><option value="work">工作</option><option value="meeting">会议</option><option value="task">任务</option><option value="personal">个人</option></select></label>' +
        '<label class="wide"><span>标题 *</span><input id="evTitle" placeholder="如：侨联换届工作碰头会"></label>' +
        '<label class="wide"><span>备注</span><textarea id="evNote" rows="3" placeholder="地点、参加人、要准备的材料…"></textarea></label>' +
      '</div>' +
      '<div class="ev-dlg-foot"><button class="ev-del" id="evDel">删除</button><span class="spacer"></span>' +
        '<button class="ev-ghost" id="evCancel">取消</button><button class="ev-save" id="evSave">保存</button></div>' +
      '</div></div>';

    c.innerHTML = html;

    // ---------- 当天明细 ----------
    function renderDetail(ds) {
      var box = $('#calDetail'); if (!box) return;
      if (!ds) {
        box.innerHTML = '<div class="empty"><span class="empty-ico">' + svg('calendar') + '</span><span>点上面的日期，查看或安排当天日程</span></div>';
        return;
      }
      var evs = eventsOn(ds, true), ot = byDate[ds];
      var rows = evs.map(function (e) {
        var k = eventKind(e.type);
        return '<div class="ev-row' + (e.done ? ' done' : '') + '" data-id="' + esc(e.id) + '">' +
          '<button class="ev-check' + (e.done ? ' on' : '') + '" data-act="toggle" title="标记完成">' + (e.done ? '✓' : '') + '</button>' +
          '<div class="ev-main"><div class="ev-title"><i class="evdot ' + k + '"></i>' + esc(e.title) + '</div>' +
          '<div class="ev-meta"><span class="ev-kind ' + k + '">' + EVENT_TYPES[k].name + '</span>' +
          (e.time ? '<span>' + esc(e.time) + '</span>' : '<span>全天</span>') +
          (e.note ? '<span class="ev-note">' + esc(e.note) + '</span>' : '') + '</div></div>' +
          '<button class="ev-edit" data-act="edit">编辑</button><button class="ev-remove" data-act="del">删</button></div>';
      }).join('');
      var otLine = ot && ot.hours > 0
        ? '<div class="ev-otline">当天加班 ' + fmtNum(ot.hours) + ' 小时 · 补贴 ¥' + fmtNum(ot.sub) + '（在加班统计里维护）</div>' : '';
      box.innerHTML = '<div class="panel-head"><h3>' + esc(ds) + ' · ' + esc(dateLabel(ds)) + '</h3><span class="count">' + evs.length + ' 项日程</span></div>' +
        (rows ? '<div class="ev-rows">' + rows + '</div>' : '<div class="empty"><span class="empty-ico">' + svg('calendar') + '</span><span>这一天还没安排工作，点下面按钮记一笔</span></div>') +
        otLine +
        '<div class="ev-addbar"><button id="evAddHere">＋ 添加这一天的日程</button></div>';

      $$('.ev-row', box).forEach(function (row) {
        var id = row.getAttribute('data-id');
        $$('[data-act]', row).forEach(function (b) {
          b.onclick = function () {
            var a = b.getAttribute('data-act'), e = findEv(id); if (!e) return;
            if (a === 'toggle') { e.done = !e.done; save(); renderCalendar(); }
            else if (a === 'edit') openDialog(id);
            else if (a === 'del') {
              if (!window.confirm('删除日程「' + e.title + '」？')) return;
              cfg.schedule = scheduleAll().filter(function (x) { return x.id !== id; });
              save(); renderCalendar(); toast('日程已删除');
            }
          };
        });
      });
      if ($('#evAddHere')) $('#evAddHere').onclick = function () { openDialog(null, ds); };
    }

    // ---------- 本月清单 ----------
    function monthListHTML() {
      var evs = monthEvents(month, true);
      var count = $('#calListCount'); if (count) count.textContent = evs.length + ' 项';
      if (!evs.length) return '<div class="empty"><span class="empty-ico">' + svg('note') + '</span><span>本月没有符合条件的日程</span></div>';
      var groups = {}, order = [];
      evs.forEach(function (e) { if (!groups[e.date]) { groups[e.date] = []; order.push(e.date); } groups[e.date].push(e); });
      return order.map(function (ds) {
        return '<div class="cal-list-day" data-date="' + esc(ds) + '"><b>' + esc(ds.slice(5)) + ' <i>' + esc(dateLabel(ds)) + '</i></b>' +
          groups[ds].map(function (e) {
            return '<span class="cal-list-ev" data-ev="' + esc(e.id) + '"><i class="evdot ' + eventKind(e.type) + (e.done ? ' done' : '') + '"></i>' +
              (e.time ? esc(e.time) + ' ' : '') + esc(e.title) + '</span>';
          }).join('') + '</div>';
      }).join('');
    }
    function bindMonthList() {
      $$('#calMonthList .cal-list-day', c).forEach(function (day) {
        day.onclick = function (ev) {
          var item = ev.target.closest ? ev.target.closest('.cal-list-ev') : null;
          var id = item && item.getAttribute('data-ev');
          if (id) { openDialog(id); return; }
          selectDate(day.getAttribute('data-date'));
        };
      });
    }

    function selectDate(ds) {
      selDate = ds;
      $$('#calGridWrap .cal-cell.selected', c).forEach(function (x) { x.classList.remove('selected'); });
      var cell = $('#calGridWrap .cal-cell[data-date="' + ds + '"]'); if (cell) cell.classList.add('selected');
      renderDetail(ds);
    }
    function bindCells() {
      $$('#calGridWrap .cal-cell[data-date]', c).forEach(function (cell) {
        cell.onclick = function (e) {
          if (e.target.closest && e.target.closest('.cal-ev')) return;   // 点日程条由单独处理
          selectDate(cell.getAttribute('data-date'));
        };
      });
      $$('#calGridWrap .cal-ev', c).forEach(function (chip) {
        chip.onclick = function (e) { e.stopPropagation(); openDialog(chip.getAttribute('data-ev')); };
      });
    }
    function repaintFiltered() {
      $('#calGridWrap').innerHTML = calendarGrid(calYear, calMonth, byDate, false);
      $('#calMonthList').innerHTML = monthListHTML();
      bindCells(); bindMonthList(); renderDetail(selDate);
    }

    // ---------- 弹窗 ----------
    function openDialog(id, presetDate) {
      var e = id ? findEv(id) : null;
      editingId = e ? e.id : null;
      $('#evDlgTitle').textContent = e ? '编辑日程' : '新增日程';
      $('#evDate').value = e ? e.date : (presetDate || selDate || dstr(new Date()));
      $('#evTime').value = e ? (e.time || '') : '';
      $('#evType').value = e ? eventKind(e.type) : 'work';
      $('#evTitle').value = e ? e.title : '';
      $('#evNote').value = e ? (e.note || '') : '';
      $('#evDel').style.display = e ? '' : 'none';
      $('#evMask').classList.add('show');
      setTimeout(function () { $('#evTitle').focus(); }, 60);
    }
    function closeDialog() { $('#evMask').classList.remove('show'); editingId = null; }
    function saveDialog() {
      var date = $('#evDate').value, title = $('#evTitle').value.trim();
      if (!date) { toast('请选择日期'); return; }
      if (!title) { toast('请填写日程标题'); return; }
      var wasEditing = !!editingId;
      var old = editingId ? findEv(editingId) : null;
      var rec = {
        id: editingId || uid2(), date: date, time: $('#evTime').value || '',
        type: eventKind($('#evType').value), title: title, note: $('#evNote').value.trim(),
        done: old ? !!old.done : false
      };
      if (editingId) {
        cfg.schedule = scheduleAll().map(function (x) { return x.id === editingId ? rec : x; });
      } else {
        if (!Array.isArray(cfg.schedule)) cfg.schedule = [];
        cfg.schedule.push(rec);
      }
      save(); closeDialog();
      var p = date.split('-'); calYear = +p[0]; calMonth = +p[1] - 1;
      selDate = date; renderCalendar(); toast(wasEditing ? '日程已更新' : '日程已添加');
    }
    window.TQOpenEvent = openDialog;

    // ---------- 绑定 ----------
    $('#calPrev').onclick = function () { calMonth--; if (calMonth < 0) { calMonth = 11; calYear--; } renderCalendar(); };
    $('#calNext').onclick = function () { calMonth++; if (calMonth > 11) { calMonth = 0; calYear++; } renderCalendar(); };
    $('#calToday').onclick = function () {
      calYear = now.getFullYear(); calMonth = now.getMonth(); selDate = dstr(now); renderCalendar();
    };
    $('#calAdd').onclick = function () { openDialog(null); };
    // 日期框统一用自绘日历（单击选日期，双击手输）
    if (window.TQDatePicker) window.TQDatePicker.attach($('#evDate'), { placeholder: '单击选日期，双击手输' });
    $('#calSearch').oninput = function () { calQuery = this.value.trim().toLowerCase(); repaintFiltered(); };
    $('#calSearchClear').onclick = function () { $('#calSearch').value = ''; calQuery = ''; repaintFiltered(); };
    $$('#calFilters .fchip', c).forEach(function (b) {
      b.onclick = function () {
        calFilter = b.getAttribute('data-f');
        $$('#calFilters .fchip', c).forEach(function (x) { x.classList.toggle('on', x === b); });
        repaintFiltered();
      };
    });
    $('#evClose').onclick = $('#evCancel').onclick = closeDialog;
    $('#evMask').onclick = function (e) { if (e.target === $('#evMask')) closeDialog(); };
    $('#evSave').onclick = saveDialog;
    $('#evDel').onclick = function () {
      var e = editingId && findEv(editingId); if (!e) return;
      if (!window.confirm('删除日程「' + e.title + '」？')) return;
      cfg.schedule = scheduleAll().filter(function (x) { return x.id !== editingId; });
      save(); closeDialog(); renderCalendar(); toast('日程已删除');
    };

    $('#calMonthList').innerHTML = monthListHTML();
    bindCells(); bindMonthList();
    renderDetail(selDate);
  }

  // ---------- 通讯录 ----------
  function renderContacts() {
    var c = $('#content');
    var list = cfg.contacts || [];
    var html = '<div class="hero"><div class="hero-left"><div class="hero-avatar">讯</div>' +
      '<div class="hero-text"><div class="hero-eyebrow">通讯录</div><h2>常用联系人</h2>' +
      '<p>常联系的人记在这里，点电话可直接拨打。自动云同步，换电脑也还在</p></div></div>' +
      '<div class="hero-stamp">' + list.length + ' 位联系人</div></div>';

    html += '<div class="contact-box"><div class="contact-bar">' +
      '<input id="contactSearch" placeholder="搜索姓名 / 单位 / 电话 / 备注"><button id="contactAdd" class="btn-primary-sm">＋ 新增联系人</button></div>' +
      '<div id="contactList"></div></div>';
    c.innerHTML = html;

    function drawList(filter) {
      var box = $('#contactList');
      var q = (filter || '').trim().toLowerCase();
      var arr = list.map(function (p, i) { return { p: p, i: i }; });
      if (q) arr = arr.filter(function (o) {
        return [o.p.name, o.p.org, o.p.phone, o.p.note].join(' ').toLowerCase().indexOf(q) >= 0;
      });
      if (!arr.length) {
        box.innerHTML = '<div class="empty"><span class="empty-ico">' + svg('box') + '</span><span>' + (q ? '没有匹配的联系人' : '还没有联系人，点右上角新增') + '</span></div>';
        return;
      }
      box.innerHTML = '<div class="contact-grid">' + arr.map(function (o) {
        var p = o.p, i = o.i;
        var initial = (p.name || '?').slice(0, 1);
        return '<div class="contact-card"><div class="contact-avatar">' + esc(initial) + '</div>' +
          '<div class="contact-info"><div class="contact-name">' + esc(p.name) + (p.tag ? ' <span class="contact-tag">' + esc(p.tag) + '</span>' : '') + '</div>' +
          (p.org ? '<div class="contact-org">' + esc(p.org) + '</div>' : '') +
          (p.phone ? '<a class="contact-tel" href="tel:' + esc(p.phone) + '">' + esc(p.phone) + '</a>' : '') +
          (p.note ? '<div class="contact-note">' + esc(p.note) + '</div>' : '') + '</div>' +
          '<div class="contact-ops"><button data-edit="' + i + '" title="编辑">✎</button><button data-del="' + i + '" title="删除">✕</button></div></div>';
      }).join('') + '</div>';
      $$('#contactList button[data-edit]', box).forEach(function (btn) {
        btn.onclick = function () { openContactForm(+btn.getAttribute('data-edit')); };
      });
      $$('#contactList button[data-del]', box).forEach(function (btn) {
        btn.onclick = function () {
          var i = +btn.getAttribute('data-del');
          if (!confirm('确定删除联系人「' + cfg.contacts[i].name + '」？')) return;
          cfg.contacts.splice(i, 1); save(); renderContacts(); toast('已删除');
        };
      });
    }
    function openContactForm(idx) {
      var p = idx != null ? cfg.contacts[idx] : null;
      var mask = $('#drawerMask'), d = $('#drawer');
      mask.hidden = false;
      d.innerHTML = '<button class="drawer-close" id="dClose">✕</button><h2>' + (p ? '编辑联系人' : '新增联系人') + '</h2><p class="dsub">信息自动云同步</p>' +
        '<div class="field"><label>姓名 *</label><input type="text" id="cName" value="' + esc(p ? p.name : '') + '"></div>' +
        '<div class="field"><label>单位 / 科室</label><input type="text" id="cOrg" value="' + esc(p ? p.org : '') + '" placeholder="如：党群工作部 统侨科"></div>' +
        '<div class="field"><label>电话</label><input type="text" id="cPhone" value="' + esc(p ? p.phone : '') + '" placeholder="手机或办公电话"></div>' +
        '<div class="field"><label>标签</label><input type="text" id="cTag" value="' + esc(p ? p.tag : '') + '" placeholder="如：同事 / 领导 / 外联"></div>' +
        '<div class="field"><label>备注</label><textarea id="cNote" rows="3" placeholder="其他要记的信息">' + esc(p ? p.note : '') + '</textarea></div>' +
        '<button class="btn primary" id="cSave" style="width:100%;margin-top:8px">保存</button>';
      $('#dClose').onclick = closeDrawer;
      mask.onclick = function (e) { if (e.target === mask) closeDrawer(); };
      $('#cSave').onclick = function () {
        var name = $('#cName').value.trim();
        if (!name) { toast('姓名要填'); return; }
        var obj = { name: name, org: $('#cOrg').value.trim(), phone: $('#cPhone').value.trim(), tag: $('#cTag').value.trim(), note: $('#cNote').value.trim() };
        if (p) cfg.contacts[idx] = obj; else cfg.contacts.push(obj);
        save(); closeDrawer(); renderContacts(); toast(p ? '已更新' : '已添加');
      };
    }
    $('#contactSearch').oninput = function () { drawList(this.value); };
    $('#contactAdd').onclick = function () { openContactForm(null); };
    drawList('');
  }

  // 模块内打开已由 showTool() 统一接管（工具视图常驻，切换不丢状态）

  // ---------- 小组件 ----------
  function renderWidget(view) {
    var c = $('#content');
    if (view === 'todo') {
      var items = cfg.todos.map(function (t, i) {
        return '<div class="todo-item ' + (t.done ? 'done' : '') + '" data-i="' + i + '">' +
          '<input type="checkbox" ' + (t.done ? 'checked' : '') + '><span class="txt">' + esc(t.text) + '</span>' +
          '<button class="x" title="删除">✕</button></div>';
      }).join('');
      c.innerHTML = '<div class="hero"><h2>待办清单</h2><p>想到什么随手记，勾掉就归档。自动保存并云同步。</p></div>' +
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
      c.innerHTML = '<div class="hero"><h2>便签</h2><p>随手写，自动保存并云同步。</p></div>' +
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
    d.innerHTML = '<button class="drawer-close" id="dClose">✕</button><h2>自定义工作台</h2><p class="dsub">所有改动自动保存并云同步，换电脑也能恢复</p>' +
      '<div class="seg" style="margin-bottom:20px">' +
      '<button data-tab="basic">基本</button><button data-tab="layout">布局</button><button data-tab="theme">外观</button><button data-tab="tools">工具</button><button data-tab="data">数据</button></div>' +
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
  // 布局改动后：若当前正在首页，即时重渲染（抽屉是独立 DOM，不受影响）
  function refreshHome() { if (currentRoute === 'home') renderHome(); }

  function renderTab(tab) {
    var b = $('#dBody');
    if (tab === 'basic') {
      b.innerHTML = '<div class="field"><label>工作台名称</label><input type="text" id="fName" value="' + esc(cfg.siteName) + '"></div>' +
        '<div class="field"><label>首页问候语</label><input type="text" id="fGreet" value="' + esc(cfg.greeting) + '"></div>' +
        '<div class="hint">名称与问候语会显示在首页顶部，改完即时生效。</div>';
      $('#fName').oninput = function () { cfg.siteName = this.value; save(); applyTheme(); };
      $('#fGreet').oninput = function () { cfg.greeting = this.value; save(); };
    } else if (tab === 'layout') {
      var lay = cfg.cards || DEFAULT_CARDS;
      var sizeLabel = { 4: '窄', 6: '半宽', 8: '宽', 12: '通栏' };
      var rows = lay.order.map(function (id, i) {
        var sz = parseInt(lay.size[id], 10) || 12;
        var sizes = [4, 6, 8, 12].map(function (n) {
          return '<button class="sz' + (n === sz ? ' on' : '') + '" data-sz="' + n + '" data-id="' + id + '">' + sizeLabel[n] + '</button>';
        }).join('');
        return '<div class="card-edit" data-id="' + id + '">' +
          '<div class="ce-top"><b>' + esc(CARD_NAMES[id] || id) + '</b>' +
          '<label class="ce-hide"><input type="checkbox" data-hide="' + id + '"' + (lay.hidden[id] ? ' checked' : '') + '>隐藏</label></div>' +
          '<div class="ce-ctrl"><span class="ce-ord"><button data-up="' + i + '"' + (i === 0 ? ' disabled' : '') + '>↑</button><button data-down="' + i + '"' + (i === lay.order.length - 1 ? ' disabled' : '') + '>↓</button></span>' +
          '<span class="ce-size">' + sizes + '</span></div></div>';
      }).join('');
      b.innerHTML = '<div class="hint" style="margin-bottom:14px">调整首页卡片的<b>上下顺序</b>与<b>宽度</b>；勾选「隐藏」后该卡不在首页显示。设置会自动云同步，改完回到首页即可看到。</div>' +
        '<div class="card-edit-list">' + rows + '</div>' +
        '<button class="btn ghost" id="cardReset" style="width:100%;margin-top:16px">恢复默认布局</button>';
      function moveCard(idx, dir) {
        var to = idx + dir; if (to < 0 || to >= lay.order.length) return;
        var m = lay.order.splice(idx, 1)[0]; lay.order.splice(to, 0, m);
        save(); renderTab('layout'); toast('顺序已保存'); refreshHome();
      }
      $$('.card-edit button[data-up]').forEach(function (btn) { btn.onclick = function () { moveCard(+btn.getAttribute('data-up'), -1); }; });
      $$('.card-edit button[data-down]').forEach(function (btn) { btn.onclick = function () { moveCard(+btn.getAttribute('data-down'), 1); }; });
      $$('.card-edit button[data-sz]').forEach(function (btn) {
        btn.onclick = function () {
          lay.size[btn.getAttribute('data-id')] = +btn.getAttribute('data-sz');
          save(); renderTab('layout'); toast('宽度已保存'); refreshHome();
        };
      });
      $$('.card-edit input[data-hide]').forEach(function (cb) {
        cb.onchange = function () {
          var id = cb.getAttribute('data-hide');
          if (cb.checked) lay.hidden[id] = true; else delete lay.hidden[id];
          save(); toast(cb.checked ? '已隐藏该卡' : '已显示该卡'); refreshHome();
        };
      });
      $('#cardReset').onclick = function () {
        cfg.cards = JSON.parse(JSON.stringify(DEFAULT_CARDS));
        save(); renderTab('layout'); refreshHome(); toast('已恢复默认布局');
      };
    } else if (tab === 'theme') {
      b.innerHTML = '<div class="field"><label>视觉风格 · 点一下整站切换（配色 / 圆角 / 阴影 / 头图 / 字体一起变）</label><div class="theme-cards" id="themeCards">' +
        THEMES.map(function (t) {
          var r = t.sw[3];
          return '<div class="theme-card ' + (cfg.theme === t.id ? 'on' : '') + '" data-v="' + t.id + '">' +
            '<div class="theme-swatch" style="background:' + t.sw[0] + ';border-color:' + t.sw[1] + '">' +
            '<span style="background:' + t.sw[2] + ';border-radius:' + r + 'px"></span>' +
            '<span style="background:' + t.sw[2] + ';border-radius:' + r + 'px"></span>' +
            '<span style="background:' + t.sw[2] + ';border-radius:' + r + 'px"></span></div>' +
            '<div class="theme-meta"><b>' + t.name + '</b><i>' + t.desc + '</i></div>' +
            (cfg.theme === t.id ? '<span class="theme-check">✓</span>' : '') + '</div>';
        }).join('') + '</div></div>' +
        '<div class="field"><label>主题色（微调当前风格）</label><div class="swatch" id="brandSw">' +
        ['#e0789f', '#d2556f', '#a78bcf', '#5b86bd', '#4fa383', '#d9915c', '#8b6fc0', '#f4704f', '#6a8f5e', '#9e3b32', '#181818'].map(function (c) {
          return '<button data-v="' + c + '" style="background:' + c + '" class="' + (cfg.brand.toLowerCase() === c ? 'on' : '') + '"></button>';
        }).join('') + '</div></div>' +
        '<div class="field"><label>卡片密度</label><div class="seg" id="densSeg">' +
        [[0.85, '紧凑'], [1, '标准'], [1.15, '宽松']].map(function (x) {
          return '<button data-v="' + x[0] + '" class="' + (cfg.density == x[0] ? 'on' : '') + '">' + x[1] + '</button>';
        }).join('') + '</div></div>';
      $('#themeCards').onclick = function (e) {
        var card = e.target.closest('.theme-card'); if (!card) return;
        var id = card.getAttribute('data-v');
        cfg.theme = id;
        // 切换风格时同步带出该风格的默认主题色
        THEMES.forEach(function (t) { if (t.id === id) cfg.brand = t.brand; });
        save(); applyTheme(); renderTab('theme'); toast('已切换风格');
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
          '<button class="ord" data-up="' + i + '" title="上移" ' + (i === 0 ? 'disabled' : '') + '>↑</button>' +
          '<button class="ord" data-down="' + i + '" title="下移" ' + (i === cfg.tools.length - 1 ? 'disabled' : '') + '>↓</button>' +
          '<label class="sw"><input type="checkbox" data-i="' + i + '" ' + (t.show !== false ? 'checked' : '') + '>显示</label>' +
          '<button data-del="' + i + '">删</button></div>';
      }).join('');
      b.innerHTML = '<div class="field"><label>工具显示 / 排序</label>' + list + '</div>' +
        '<button class="drow"><span class="btn primary" id="addNewTool">＋ 新增工具</span></button>' +
        '<div class="hint">勾选控制首页「常用功能」是否显示；↑↓ 调整首页排列顺序；删除会移除该工具配置。新增工具需先把页面放进 modules 目录，再在此登记入口。</div>' +
        '<div id="newToolForm"></div>';
      $$('.tool-edit-item input').forEach(function (cb) {
        cb.onchange = function () { cfg.tools[+cb.getAttribute('data-i')].show = cb.checked; save(); };
      });
      function move(idx, dir) {
        var to = idx + dir;
        if (to < 0 || to >= cfg.tools.length) return;
        var m = cfg.tools.splice(idx, 1)[0];
        cfg.tools.splice(to, 0, m);
        save(); renderTab('tools'); toast('顺序已保存');
      }
      $$('.tool-edit-item button[data-up]').forEach(function (btn) {
        btn.onclick = function () { move(+btn.getAttribute('data-up'), -1); };
      });
      $$('.tool-edit-item button[data-down]').forEach(function (btn) {
        btn.onclick = function () { move(+btn.getAttribute('data-down'), 1); };
      });
      $$('.tool-edit-item button[data-del]').forEach(function (btn) {
        btn.onclick = function () {
          var i = +btn.getAttribute('data-del');
          if (['overtime', 'seating', 'pdf', 'ai', 'govdoc', 'lottery', 'famfin'].indexOf(cfg.tools[i].id) >= 0) { toast('内置功能不能删除'); return; }
          cfg.tools.splice(i, 1); save(); renderTab('tools'); toast('已移除');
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
      // v10：整站备份取代零散的导出/导入；代码 + 数据 + 云端快照一次打包
      b.innerHTML = '<div class="hint" id="tqCloudSyncTip" style="margin-bottom:12px">' +
        (cloudOn() ? '云端同步已开启：工作台所有个人数据自动上云，换电脑打开同一链接自动恢复。' : '当前未连接云端：用云端链接打开后会自动开启同步，本机数据会首次上传到云端。') +
        '</div><div id="backupHost"></div>';
      if (window.TQBackup) {
        window.TQBackup.render($('#backupHost'), {
          toast: toast,
          onReset: function () {
            if (!confirm('确定恢复出厂设置？主题、待办、便签、网址与通讯录会被清空，且不可撤销。加班与排座数据不受影响。')) return;
            cfg = JSON.parse(JSON.stringify(DEFAULT_CFG)); save(); applyTheme(); route('home'); closeDrawer(); toast('已恢复默认');
          }
        });
      } else {
        b.innerHTML = '<div class="hint">备份组件未加载，请刷新页面重试。</div>';
      }
    }
  }

  // 工具 iframe 请求当前主题时，回推一份（主题桥接的握手）
  window.addEventListener('message', function (e) {
    if (e && e.data && e.data.type === 'tq:theme:ask') pushThemeToTools();
  });

  // ---------- 启动 ----------
  // 刷新后回到上次所在页面（工具里刷新就还在工具里），只在本标签页会话内记住
  var startView = 'home';
  try { startView = sessionStorage.getItem('tq_last_route') || 'home'; } catch (e) {}
  var validViews = ['home', 'tools', 'calendar', 'contacts', 'todo', 'links', 'note', 'more']
    .concat(cfg.tools.map(function (t) { return t.id; }));
  if (validViews.indexOf(startView) < 0) startView = 'home';
  normalizePersistOT();
  applyTheme();
  renderNav('home');
  route(startView);
  $('#btnTheme').onclick = function () { openDrawer('theme'); };
  $('#btnCustom').onclick = function () { openDrawer('basic'); };
  // 移动端 App 外壳事件
  if ($('#abTheme')) $('#abTheme').onclick = function () { openDrawer('theme'); };
  if ($('#abCustom')) $('#abCustom').onclick = function () { openDrawer('basic'); };
  $$('#tabBar .tab').forEach(function (b) {
    b.onclick = function () { route(b.getAttribute('data-view')); };
  });
  // 云服务异步同步（不影响首屏）：本地先渲染，云端数据到达后再增量更新
  initCloudSync();
})();
