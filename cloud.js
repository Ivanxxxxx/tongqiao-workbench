/* 统侨科工作台 · 云服务接入层
 * 用官方 @tencent-ai/workbuddy-cloud-sdk（本地托管 IIFE 版）连接应用专属云数据库。
 * 数据模型：单租户状态表 public.workbench_state(slot TEXT PK, payload JSONB, updated_at)
 *   slot = 'cfg'       → 工作台配置（主题/待办/便签/网址/通讯录/工具顺序）
 *   slot = 'overtime'  → 加班记录数组（与加班模块同源 localStorage 一致）
 *   slot = 'seating'   → 宴席排座方案（如模块写入该 slot）
 * 策略：云端为权威副本；本地先渲染保证快，启动后异步拉云比对时间戳；
 *       任何写入先落本地再防抖上云；云端不可用时静默降级为纯本地，不影响使用。
 * 安全：publishableKey 仅标识应用、无权限；服务端强制 exact Origin 校验。
 *       故仅在本应用发布域名下云调用生效，其他域名自动走本地模式。
 */
(function () {
  'use strict';

  // publicConfig（来自 WorkBuddy 云服务开通结果，前端可公开）
  var CFG = {
    endpoint: 'https://tongqiao-workbench.app.workbuddy.host',
    oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
    publishableKey: 'wbpk_at72ZdNNSanowZzdy6lslq_pwfzo54cHq1umuw8LpW2zj8h2pfdaqb4',
    resourceId: 'wbcs_Che6T3de9M7LcJMXSwqqqD'
  };

  var cloud = null;
  var ready = false;
  try {
    if (window.WorkBuddyCloud && typeof window.WorkBuddyCloud.createWorkBuddyCloud === 'function') {
      cloud = window.WorkBuddyCloud.createWorkBuddyCloud(CFG);
      ready = !!cloud && !!cloud.database;
    }
  } catch (e) { ready = false; }

  var TABLE = 'workbench_state';

  function isReady() {
    // 测试开关：验证脚本注入 window.__TQ_NO_CLOUD__=true 时禁用云同步，避免测试数据污染真实云端
    if (window.__TQ_NO_CLOUD__) return false;
    return ready;
  }

  // 读取一个 slot，返回 { data, ts } 或 null；任何失败返回 null（调用方据此走本地）
  function get(slot) {
    if (!ready) return Promise.resolve(null);
    return cloud.database.from(TABLE).select('payload').eq('slot', slot).maybeSingle()
      .then(function (res) {
        if (res.error || !res.data || !res.data.payload) return null;
        var p = res.data.payload;
        if (typeof p === 'string') { try { p = JSON.parse(p); } catch (e) { return null; } }
        if (!p || typeof p !== 'object' || !Object.prototype.hasOwnProperty.call(p, 'data')) return null;
        return { data: p.data, ts: Number(p.ts) || 0 };
      })
      .catch(function () { return null; });
  }

  // 写入一个 slot（upsert）。ts 由调用方传入以便记录同步水位；成功返回该 ts，失败返回 false
  function set(slot, data, ts) {
    if (!ready) return Promise.resolve(false);
    var t = Number(ts) || Date.now();
    var payload = { data: data, ts: t };
    return cloud.database.from(TABLE)
      .upsert({ slot: slot, payload: payload })
      .select()
      .then(function (res) { return !res.error ? t : false; })
      .catch(function () { return false; });
  }

  window.TQCloud = {
    ready: function () { return Promise.resolve(ready); },
    enabled: isReady,
    get: get,
    set: set,
    // 供诊断用：返回一个探针，真实写一条再读回，判断云端链路是否可用
    probe: function () {
      if (!ready) return Promise.resolve(false);
      return set('__probe__', { ping: 'pong', at: Date.now() })
        .then(function (ok) { if (!ok) return false; return get('__probe__'); })
        .then(function (r) { return !!(r && r.data && r.data.ping === 'pong'); })
        .catch(function () { return false; });
    }
  };
})();
