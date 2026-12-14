/* 统侨科工作台 · 公文参考库
 * 把「内置 167 份素材」与「用户上传的文件」统一成可检索的参考池：
 *  1) 文本提取：docx（mammoth）/ pdf（pdf.js）/ txt,md（直接读）
 *  2) 检索打分：标题命中权重高，正文命中次之，按文种关键词加权
 *  3) 片段挑选：每份材料只取与问题最相关的段落，总预算内拼进提示词
 * 依赖：window.mammoth / window.pdfjsLib（按需加载，与格式转换工具共用）。
 */
(function () {
  'use strict';

  var UPLOAD_KEY = 'tq_gov_uploads';       // 用户上传文件（localStorage，只存文本）
  var PICK_KEY = 'tq_gov_picked';          // 勾选的参考路径列表
  var MAX_FILE = 8 * 1024 * 1024;          // 单文件 8MB
  var MAX_SAVE = 4 * 1024 * 1024;          // 本地存储总量约 4MB（留余量）
  var CHAR_BUDGET = 30000;                 // 注入提示词的总字符预算（约 1.5 万 token）

  // 文种关键词：检索时给相关素材加权
  var TYPE_HINTS = {
    '通知': ['通知', '发布', '传达', '贯彻', '要求'],
    '请示': ['请示', '批复', '申请', '妥否', '请予'],
    '报告': ['报告', '汇报', '反映', '情况'],
    '函': ['函', '商洽', '询问', '答复', '函复'],
    '讲话稿': ['讲话', '发言', '会议', '同志们'],
    '工作总结': ['总结', '成效', '回顾', '工作小结'],
    '工作方案': ['方案', '部署', '任务', '措施', '保障'],
    '会议纪要': ['纪要', '会议', '议定', '参会'],
    '通报': ['通报', '表彰', '批评', '情况']
  };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // ---------- 本地存储 ----------
  function loadUploads() {
    try { return JSON.parse(localStorage.getItem(UPLOAD_KEY) || '[]'); } catch (e) { return []; }
  }
  function saveUploads(list) {
    try { localStorage.setItem(UPLOAD_KEY, JSON.stringify(list)); return true; }
    catch (e) { return false; }
  }
  function loadPicked() {
    try { return JSON.parse(localStorage.getItem(PICK_KEY) || '[]'); } catch (e) { return []; }
  }
  function savePicked(list) {
    try { localStorage.setItem(PICK_KEY, JSON.stringify(list)); } catch (e) {}
  }

  // ---------- 文本提取 ----------
  function ensureLib(name) {
    if (name === 'mammoth' && window.mammoth) return Promise.resolve();
    if (name === 'pdfjs' && window.pdfjsLib) {
      if (window.pdfjsLib.GlobalWorkerOptions) window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf/pdf.worker.min.js';
      return Promise.resolve();
    }
    var src = name === 'mammoth' ? 'vendor/pdf/mammoth.browser.min.js' : 'vendor/pdf/pdf.min.js';
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src; s.onload = res;
      s.onerror = function () { rej(new Error('解析器加载失败：' + src)); };
      document.head.appendChild(s);
    }).then(function () {
      if (name === 'pdfjs' && window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions)
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf/pdf.worker.min.js';
    });
  }
  function textFromTxt(file) { return file.text(); }
  function textFromDocx(file) {
    return ensureLib('mammoth').then(function () {
      return window.mammoth.extractRawText({ arrayBuffer: file.arrayBuffer() });
    }).then(function (r) { return r.value || ''; });
  }
  function textFromPdf(file) {
    return ensureLib('pdfjs').then(function () {
      return file.arrayBuffer();
    }).then(function (buf) {
      return window.pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    }).then(function (pdf) {
      var jobs = [];
      for (var i = 1; i <= pdf.numPages; i++) jobs.push(pdf.getPage(i).then(function (p) { return p.getTextContent(); }));
      return Promise.all(jobs);
    }).then(function (pages) {
      return pages.map(function (tc) {
        var last = null, line = '';
        return tc.items.map(function (it) {
          var s = it.str || '';
          var y = it.transform ? Math.round(it.transform[5]) : null;
          if (last !== null && y !== null && Math.abs(y - last) > 3) { line += '\n'; }
          last = y; line += s; return null;
        }), line;
      }).join('\n');
    });
  }
  function extract(file) {
    var name = (file.name || '').toLowerCase();
    if (/\.(txt|md|markdown|csv|json)$/.test(name)) return textFromTxt(file);
    if (/\.docx?$/.test(name)) return textFromDocx(file);
    if (/\.pdf$/.test(name)) return textFromPdf(file);
    return Promise.reject(new Error('不支持的格式：' + (file.name || '未知')));
  }

  /** 解析用户选择的文件，返回可加入参考池的记录数组 */
  function addFiles(files) {
    var arr = Array.prototype.slice.call(files || []);
    if (!arr.length) return Promise.resolve([]);
    var tooBig = arr.filter(function (f) { return f.size > MAX_FILE; });
    if (tooBig.length) return Promise.reject(new Error('文件超过 8MB：' + tooBig.map(function (f) { return f.name; }).join('、')));
    var existing = loadUploads();
    var used = existing.reduce(function (n, x) { return n + (x.text || '').length; }, 0);
    return Promise.all(arr.map(function (f) {
      return extract(f).then(function (text) {
        return { path: 'upload:' + f.name, title: f.name, cat: '我的文件',
                 text: String(text || '').slice(0, 120000), size: f.size, at: Date.now() };
      });
    })).then(function (recs) {
      recs = recs.filter(function (r) { return r.text && r.text.replace(/\s/g, '').length > 10; });
      used += recs.reduce(function (n, x) { return n + x.text.length; }, 0);
      if (used > MAX_SAVE) throw new Error('参考内容太多，请先删掉一些已上传文件');
      var map = {};
      existing.concat(recs).forEach(function (r) { map[r.path] = r; });
      var list = Object.keys(map).map(function (k) { return map[k]; });
      if (!saveUploads(list)) throw new Error('本地空间不足，无法保存');
      return recs;
    });
  }
  function removeUpload(path) {
    var list = loadUploads().filter(function (x) { return x.path !== path; });
    saveUploads(list);
    var picked = loadPicked().filter(function (p) { return p !== path; });
    savePicked(picked);
    return list;
  }

  // ---------- 检索打分 ----------
  function tokenize(s) {
    var out = [];
    String(s || '').toLowerCase().replace(/[a-z0-9]+|[\u4e00-\u9fa5]{1,4}/g, function (m) {
      if (/[\u4e00-\u9fa5]/.test(m)) {
        for (var i = 0; i < m.length; i++) out.push(m[i]);
      } else out.push(m);
      return m;
    });
    return out;
  }
  function scoreDoc(doc, query, type) {
    var qt = tokenize(query);
    var title = (doc.title || '').toLowerCase();
    var body = (doc.text || '').toLowerCase();
    var hints = TYPE_HINTS[type] || [];
    var s = 0;
    // 没有查询词时也算文种加权，勾选参考库即可按文种挑相关材料
    if (!qt.length && !hints.length) return 0;
    qt.forEach(function (w) {
      if (w.length < 1) return;
      if (title.indexOf(w) >= 0) s += 6;
      var c = body.split(w).length - 1;
      s += Math.min(c, 8) * 0.6;
    });
    hints.forEach(function (h) {
      if (title.indexOf(h) >= 0) s += 4;
      if (body.indexOf(h) >= 0) s += 1;
    });
    return s;
  }
  /** 从长文中挑最相关的段落，避免把整篇塞满预算 */
  function pickSnippets(doc, query, type, cap) {
    var text = String(doc.text || '').replace(/\r/g, '');
    var paras = text.split(/\n{1,}/).map(function (x) { return x.trim(); }).filter(function (x) { return x.length >= 8; });
    var qt = tokenize(query).concat(TYPE_HINTS[type] || []);
    var scored = paras.map(function (p, i) {
      var low = p.toLowerCase(), s = 0;
      qt.forEach(function (w) { if (w.length > 0 && low.indexOf(w) >= 0) s += w.length > 1 ? 3 : 1; });
      return { i: i, p: p, s: s };
    }).sort(function (a, b) { return b.s - a.s || a.i - b.i; });
    var chosen = scored.filter(function (x) { return x.s > 0; }).slice(0, 12);
    if (!chosen.length) chosen = scored.slice(0, 6); // 没有命中也取开头几段
    chosen.sort(function (a, b) { return a.i - b.i; });
    var out = [], used = 0;
    chosen.forEach(function (x) {
      if (used + x.p.length > cap) return;
      out.push(x.p); used += x.p.length + 1;
    });
    return out.join('\n');
  }

  /** 按勾选/检索结果，生成注入提示词的参考文本 */
  function buildContext(docs, query, type, budget) {
    budget = budget || CHAR_BUDGET;
    var ranked = docs.map(function (d) { return { doc: d, score: scoreDoc(d, query, type) }; })
      .sort(function (a, b) { return b.score - a.score; });
    var parts = [], used = 0;
    ranked.forEach(function (r) {
      if (used >= budget) return;
      var cap = Math.min(6000, Math.max(1200, Math.floor(budget / Math.max(1, ranked.length))));
      var snip = pickSnippets(r.doc, query, type, Math.min(cap, budget - used));
      if (!snip) return;
      parts.push('【参考：《' + r.doc.title + '》】\n' + snip);
      used += snip.length + r.doc.title.length + 12;
    });
    return parts.join('\n\n');
  }

  window.TQGovRef = {
    addFiles: addFiles, removeUpload: removeUpload, extract: extract,
    loadUploads: loadUploads, loadPicked: loadPicked, savePicked: savePicked,
    scoreDoc: scoreDoc, pickSnippets: pickSnippets, buildContext: buildContext,
    tokenize: tokenize, TYPE_HINTS: TYPE_HINTS, CHAR_BUDGET: CHAR_BUDGET,
    esc: esc, UPLOAD_KEY: UPLOAD_KEY, PICK_KEY: PICK_KEY
  };
})();
