/* 统侨科工作台 · 格式转换工具 v11
 * PDF ⇄ Word / PPT / 图片，纯浏览器本地处理，文件不上传、不联网。
 * v11：Word→PDF 增「文字版（浏览器原生打印，可搜索）」与「图片版（直接下载，按元素分页）」；
 *      PDF→PPT 增「可编辑内容版（文字框+图片按原页位置）」与「页面图片版（1:1 原样）」。
 * 依赖（本地 vendor/pdf）：pdf.js、jsPDF、docx、mammoth、pptxgenjs、html2canvas、JSZip。
 */
(function () {
  'use strict';
  var MODES = [
    { id: 'pdf2word', name: 'PDF → Word（可编辑）', desc: '文字可改、照片保留、自动还原双栏顺序；底色图标不带入', icon: 'W', accept: '.pdf', multi: false, out: 'docx' },
    { id: 'pdf2wordimage', name: 'PDF → Word（图片版）', desc: '每页做成图片，版面 1:1 原样，但文字不能编辑', icon: 'I', accept: '.pdf', multi: false, out: 'docx' },
    { id: 'word2pdf', name: 'Word → PDF', desc: '标题表格图片都在；文字版可搜索，图片版直接下载', icon: 'P', accept: '.docx', multi: false, out: 'pdf' },
    { id: 'pdf2ppt', name: 'PDF → PPT', desc: '默认可编辑文字与图片；也可选页面图片版原样呈现', icon: 'S', accept: '.pdf', multi: false, out: 'pptx' },
    { id: 'pdf2img', name: 'PDF → 图片', desc: '逐页导出 PNG，多页打包 ZIP', icon: 'I', accept: '.pdf', multi: false, out: 'zip' },
    { id: 'img2pdf', name: '图片 → PDF', desc: '多张图片按顺序合成一个 PDF', icon: 'M', accept: 'image/*', multi: true, out: 'pdf' }
  ];
  var root = null, mode = MODES[0], toast = null, busy = false;
  var picked = [];

  function $(s) { return root.querySelector(s); }
  function $$(s) { return Array.prototype.slice.call(root.querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function baseName(n) { return String(n || '文件').replace(/\.[^.]+$/, ''); }
  function status(msg) { var s = $('#cvStatus'); if (s) s.textContent = msg; }
  function progress(pct) { var b = $('#cvBar'); if (b) b.style.width = Math.max(0, Math.min(100, pct)) + '%'; }
  function download(blob, name) {
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1500);
  }
  function bufOf(file) { return file.arrayBuffer ? file.arrayBuffer() : new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(r.result); }; r.onerror = rej; r.readAsArrayBuffer(file); }); }
  function canvasBlob(cv, type, q) { return new Promise(function (res) { cv.toBlob(function (b) { res(b); }, type || 'image/png', q); }); }
  function canvasData(cv, q) { return cv.toDataURL('image/jpeg', q || 0.92); }

  function ensurePdfjs() {
    var L = window.pdfjsLib;
    if (!L) throw new Error('PDF 解析库未加载，请刷新页面重试');
    if (L.GlobalWorkerOptions) L.GlobalWorkerOptions.workerSrc = 'vendor/pdf/pdf.worker.min.js';
    return L;
  }
  function renderPage(page, scale) {
    var vp = page.getViewport({ scale: scale || 1.6 });
    var cv = document.createElement('canvas');
    cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
    var ctx = cv.getContext('2d', { alpha: false });
    return page.render({ canvasContext: ctx, viewport: vp, canvas: cv }).promise.then(function () { return cv; });
  }

  function render(rootEl, ctx) {
    root = rootEl; toast = (ctx && ctx.toast) || function () {};
    picked = []; busy = false;
    // 工具一打开就绑定本地 worker，避免第一次转换时才初始化造成白屏等待
    if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf/pdf.worker.min.js';
    }
    root.innerHTML =
      '<div class="cv-hero"><div><div class="ot-kicker">格式转换</div><h2>PDF 与 Word / PPT / 图片互转</h2>' +
      '<p>全部在本机浏览器完成，文件不上传、不联网。转换大文件请耐心等待，不要关闭页面。</p></div>' +
      '<div class="cv-badge">本地处理 · 不上传</div></div>' +
      '<div class="cv-modes">' + MODES.map(function (m, i) {
        return '<button class="cv-mode' + (i === 0 ? ' on' : '') + '" data-mode="' + m.id + '">' +
          '<span class="cv-mico">' + m.icon + '</span><b>' + m.name + '</b><i>' + m.desc + '</i></button>';
      }).join('') + '</div>' +
      '<div class="cv-panel"><div class="cv-head"><h3 id="cvTitle"></h3><span class="ot-sub" id="cvHint"></span></div>' +
      '<div class="cv-drop" id="cvDrop"><div class="cv-drop-ico">＋</div><div class="cv-drop-t">点这里选择文件，或把文件拖进来</div><div class="cv-drop-s" id="cvAccept"></div></div>' +
      '<div class="cv-files" id="cvFiles"></div>' +
      '<div class="cv-opts">' +
        '<label class="cv-opt" id="cvWordModeBox" style="display:none"><span>生成方式</span><select id="cvWordMode"><option value="print">文字版（可搜索，推荐）</option><option value="image">图片版（直接下载）</option></select></label>' +
        '<label class="cv-opt" id="cvPptModeBox" style="display:none"><span>幻灯片方式</span><select id="cvPptMode"><option value="editable">可编辑内容版（推荐）</option><option value="image">页面图片版（1:1 原样）</option></select></label>' +
        '<label class="cv-opt"><span>清晰度</span><select id="cvScale"><option value="1.4">标准（快）</option><option value="1.8" selected>清晰（推荐）</option><option value="2.4">高清（慢）</option></select></label>' +
        '<label class="cv-opt"><span>输出文件名</span><input id="cvName" placeholder="留空自动命名"></label>' +
      '</div>' +
      '<div class="ot-actions"><button class="ot-btn primary" id="cvGo">开始转换</button><button class="ot-btn ghost" id="cvReset">清空</button></div>' +
      '<div class="cv-progress"><div class="cv-bar" id="cvBar"></div></div>' +
      '<div class="cv-status" id="cvStatus">准备好了，选一个功能开始</div>' +
      '<div id="cvResult"></div></div>';

    $$('.cv-mode').forEach(function (b) {
      b.onclick = function () {
        if (busy) { toast('转换中，请稍候'); return; }
        $$('.cv-mode').forEach(function (x) { x.classList.remove('on'); }); b.classList.add('on');
        mode = MODES.filter(function (m) { return m.id === b.getAttribute('data-mode'); })[0];
        picked = []; updateMeta();
      };
    });
    $('#cvGo').onclick = convert;
    $('#cvReset').onclick = function () { if (busy) return; picked = []; updateMeta(); progress(0); status('已清空'); $('#cvResult').innerHTML = ''; };
    $('#cvWordMode').onchange = function () {
      status(this.value === 'image'
        ? '图片版：按元素重新分页后直接下载 PDF，文字不可搜索'
        : '文字版：打开浏览器打印窗口，目标选「另存为 PDF」，文字可搜索');
    };
    $('#cvPptMode').onchange = function () {
      status(this.value === 'image'
        ? '页面图片版：每页 PDF 原样铺满一页幻灯片，文字不可编辑'
        : '可编辑内容版：按原页位置还原文字框与图片，文字可直接修改');
    };
    var drop = $('#cvDrop');
    drop.onclick = function () { pick(); };
    drop.ondragover = function (e) { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = function () { drop.classList.remove('over'); };
    drop.ondrop = function (e) {
      e.preventDefault(); drop.classList.remove('over');
      addFiles(e.dataTransfer.files);
    };
    updateMeta();
  }

  function updateMeta() {
    if (!root) return;
    $('#cvTitle').textContent = mode.name;
    $('#cvHint').textContent = mode.desc;
    $('#cvAccept').textContent = '支持：' + mode.accept + (mode.multi ? '（可多选，按顺序合并）' : '（单次一个文件）');
    var wb = $('#cvWordModeBox'), pb = $('#cvPptModeBox');
    if (wb) wb.style.display = mode.id === 'word2pdf' ? '' : 'none';
    if (pb) pb.style.display = mode.id === 'pdf2ppt' ? '' : 'none';
    var box = $('#cvFiles');
    box.innerHTML = picked.length ? '<div class="cv-filelist">' + picked.map(function (f, i) {
      return '<span class="cv-file">' + esc(f.name) + '<button data-rm="' + i + '" title="移除">×</button></span>';
    }).join('') + '</div>' : '';
    $$('[data-rm]').forEach(function (b) {
      b.onclick = function (e) { e.stopPropagation(); picked.splice(+b.getAttribute('data-rm'), 1); updateMeta(); };
    });
    if (!$('#cvName').value) $('#cvName').placeholder = picked.length ? (baseName(picked[0].name) + '_' + mode.out) : '留空自动命名';
  }
  function pick() {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = mode.accept; inp.multiple = !!mode.multi;
    inp.onchange = function () { addFiles(inp.files); inp.value = ''; };
    inp.click();
  }
  function addFiles(files) {
    var arr = Array.prototype.slice.call(files || []);
    if (!arr.length) return;
    if (mode.multi) picked = picked.concat(arr); else picked = [arr[0]];
    updateMeta();
    status('已选择 ' + picked.length + ' 个文件，点「开始转换」');
  }

  function wantName() { return ($('#cvName').value || '').trim() || (picked.length ? baseName(picked[0].name) + '_' + mode.out : '转换结果'); }
  function finish(blob, ext, name) {
    download(blob, (name || wantName()) + '.' + ext);
    progress(100); status('转换完成，已开始下载');
    $('#cvResult').innerHTML = '<div class="cv-done">✓ 转换完成：' + esc((name || wantName()) + '.' + ext) + '　<span>浏览器已开始下载，如未下载请检查拦截设置。</span></div>';
    toast('转换完成');
  }

  function convert() {
    if (busy) return;
    if (!picked.length) { toast('请先选择文件'); return; }
    busy = true; $('#cvGo').disabled = true; progress(2); status('正在准备…');
    $('#cvResult').innerHTML = '';   // 清掉上一次的转换结果，失败后不能残留旧的「转换完成」
    var scale = parseFloat($('#cvScale').value) || 1.8;
    var fn = {
      pdf2word: function () { return pdfToWordText(); },
      pdf2wordimage: function () { return pdfToWordImage(scale); },
      word2pdf: wordToPdf,
      pdf2ppt: function () { return pdfToPpt(scale); },
      pdf2img: function () { return pdfToImages(scale); },
      img2pdf: imagesToPdf
    }[mode.id];
    fn().then(function (r) {
      if (r.printed) {
        progress(100);
        status(r.note || '已打开打印窗口，请在目标里选「另存为 PDF」');
        $('#cvResult').innerHTML = '<div class="cv-done">✓ 已打开浏览器打印窗口　<span>目标选「另存为 PDF」即可保存；文字可搜索，标题、表格、图片与分页由浏览器原生排版。</span></div>';
        toast('已打开打印窗口');
        return;
      }
      finish(r.blob, r.ext, r.name);
      if (r.note) status('转换完成：' + r.note);
    }).catch(function (err) {
      status('转换失败：' + (err && err.message ? err.message : err));
      toast('转换失败，请看下方提示');
      console.error(err);
    }).then(function () { busy = false; $('#cvGo').disabled = false; });
  }

  // PDF → Word 文字版：从 PDF 文字层重建可编辑段落
  // 说明：只处理文字层；扫描件/图片 PDF 没有文字，明确提示，不生成空文档忽悠人。
  // 部分 PDF（尤其 CUPS/老字体生成）提取出的汉字是康熙部首兼容字形（⼯／⽂／⼀），
  // 只把这些兼容区字符做 NFKC 归一，转成正常汉字，保证在 Word 里可搜索、可复制。
  // 康熙部首 NFKC 就能还原；CJK 部首补充区没有兼容映射，补一张常用简体字表
  var RADICAL_MAP = {
    '\u2EC1': '虎', '\u2EC2': '衣', '\u2EC4': '西', '\u2EC5': '见', '\u2EC9': '贝',
    '\u2ECB': '车', '\u2ED3': '长', '\u2ED4': '门', '\u2ED8': '青', '\u2EDA': '页',
    '\u2EDB': '风', '\u2EDC': '飞', '\u2EE0': '食', '\u2EE2': '马', '\u2EE3': '骨',
    '\u2EE4': '鬼', '\u2EE5': '鱼', '\u2EE6': '鸟', '\u2EE8': '麦', '\u2EE9': '黄',
    '\u2EEB': '齐', '\u2EEC': '齐', '\u2EED': '齿', '\u2EEE': '齿',
    '\u2EEF': '龙', '\u2EF0': '龙', '\u2EF1': '龟', '\u2EF3': '龟'
  };
  function normalizeCJK(s) {
    return String(s == null ? '' : s).replace(/[\u2E80-\u2FDF\uF900-\uFAFF]/g, function (ch) {
      if (RADICAL_MAP[ch]) return RADICAL_MAP[ch];
      try { var n = ch.normalize('NFKC'); return n && n.length ? n : ch; } catch (e) { return ch; }
    });
  }
  function pdfTextLines(items, pageW, pageH) {
    var rows = [];
    items.forEach(function (it) {
      var s = normalizeCJK(it.str).replace(/[\r\n\u00ad]/g, '');
      if (!s) return;
      var t = it.transform || [1, 0, 0, 1, 0, 0];
      var x = Number(t[4]) || 0, y = Number(t[5]) || 0;
      var fs = Math.abs(Number(t[3]) || Number(t[0]) || 11);
      var w = Number(it.width) || 0;
      var font = String(it.fontName || '');
      var tol = Math.max(2.5, fs * 0.45);
      var row = null;
      for (var i = rows.length - 1; i >= 0; i--) {
        if (Math.abs(rows[i].y - y) <= tol) { row = rows[i]; break; }
        if (rows[i].y - y > tol * 3) break;
      }
      if (!row) { row = { y: y, parts: [], x0: x, fs: fs }; rows.push(row); }
      var last = row.parts[row.parts.length - 1];
      if (last) {
        var gap = x - (last.x + last.w);
        if (gap > Math.max(1.2, fs * 0.26) && !/^\s/.test(s)) {
          row.parts.push({ str: ' ', x: last.x + last.w, w: gap, fs: fs, bold: false });
        }
      }
      row.parts.push({ str: s, x: x, w: w, fs: fs, bold: /bold|black|heavy/i.test(font) });
      if (x < row.x0) row.x0 = x;
      if (fs > row.fs) row.fs = fs;
    });
    rows.sort(function (a, b) { return b.y - a.y; });
    return rows.map(function (r) {
      r.parts.sort(function (a, b) { return a.x - b.x; });
      var text = r.parts.map(function (p) { return p.str; }).join('').replace(/[ \t]+/g, ' ').trim();
      if (!text) return null;
      var lastP = r.parts[r.parts.length - 1];
      var right = lastP.x + lastP.w;
      var fs = r.fs;
      var         center = Math.abs((r.x0 + right) / 2 - pageW / 2) < Math.max(14, pageW * 0.045);
      var toRight = r.x0 > pageW * 0.45 && right > pageW * 0.86;
      var heading = fs >= 18 ? 1 : (fs >= 14 && r.y > pageH * 0.68 && center ? 2 : 0);
      return {
        text: text, fs: fs, y: r.y, x0: r.x0, x1: right,
        bold: r.parts.some(function (p) { return p.bold; }) || heading > 0,
        align: center ? 'center' : (toRight ? 'right' : 'left'),
        heading: heading
      };
    }).filter(Boolean);
  }

  // 分栏检测：按 x 坐标把文字行分成若干竖栏，栏内按 y 从大到小（自上而下），栏间从左到右。
  // 简历/报纸这类左右双栏，若整页按 y 混排会把左右栏文字串成一句"乱码"，必须先分栏再排序。
  // 做法：收集所有行的水平中心，找最大的空白间隙作为栏分界；只在间隙足够宽时才分栏。
  function splitColumns(lines, pageW) {
    if (lines.length < 6) return [lines];
    var split = pageW * 0.12;                 // 栏间空白至少要占页宽 12%，避免把正常字距当分栏
    var best = null;
    // 候选切点：取每行中心，检查其左右是否有一条明显的竖直空白带
    var mids = lines.map(function (l) { return (l.x0 + (l.x1 || l.x0)) / 2; }).sort(function (a, b) { return a - b; });
    for (var i = 1; i < mids.length; i++) {
      var mid = (mids[i - 1] + mids[i]) / 2;
      var leftMax = mids[i - 1], rightMin = mids[i];
      var occupied = mids.some(function (m) { return Math.abs(m - mid) < 1; });
      if (occupied) continue;
      var gap = rightMin - leftMax;
      if (gap < split || mid < pageW * 0.25 || mid > pageW * 0.75) continue;
      // 左栏需有 >=3 行、右栏需有 >=3 行，避免把孤立的右对齐文字当一栏
      var lc = lines.filter(function (l) { return (l.x0 + (l.x1 || l.x0)) / 2 < mid; }).length;
      var rc = lines.length - lc;
      if (lc < 3 || rc < 3) continue;
      if (!best || gap > best.gap) best = { at: mid, gap: gap, lc: lc, rc: rc };
    }
    if (!best) return [lines];
    var left = [], right = [];
    lines.forEach(function (l) {
      var m = (l.x0 + (l.x1 || l.x0)) / 2;
      (m < best.at ? left : right).push(l);
    });
    // 递归检测每栏内部是否还有分栏（三栏版面），最多两层
    return splitColumns(left, best.at * 2).concat(splitColumns(right, (pageW - best.at) * 2));
  }
  function orderLines(lines, pageW) {
    var cols = splitColumns(lines, pageW);
    var out = [];
    cols.forEach(function (col, ci) {
      col.sort(function (a, b) { return b.y - a.y || a.x0 - b.x0; });
      col.forEach(function (l) { l._col = ci; });
      out = out.concat(col);
    });
    return { lines: out, columns: cols.length, colMid: pageW / 2 };
  }

  // 提取 PDF 页里的位图对象（照片/插图），转成 PNG 的 ArrayBuffer，供 docx.ImageRun 使用。
  // Chromium/Skia 生成的 PDF 常把整幅证件照作为一个 ImageBitmap；只用文字层会把照片丢掉。
  function extractImages(page) {
    var N = window.pdfjsLib && window.pdfjsLib.OPS;
    if (!N) return Promise.resolve([]);
    return page.getOperatorList().catch(function () { return { fnArray: [], argsArray: [] }; }).then(function (op) {
    var refs = [], seen = {};
    op.fnArray.forEach(function (f, i) {
      if (f === N.paintImageXObject || f === N.paintJpegXObject) {
        var ref = op.argsArray[i] && op.argsArray[i][0];
        var key = ref && ref.toString ? ref.toString() : String(i);
        if (ref && !seen[key]) { seen[key] = 1; var ps = guessImagePos(op, i); refs.push({ ref: ref, x: ps.x, y: ps.y }); }
      }
    });
    return Promise.all(refs.map(function (item) {
      var job;
      try {
        var got = page.objs.get(item.ref);
        job = (got && typeof got.then === 'function') ? got : Promise.resolve(got);
      } catch (e) { job = Promise.resolve(null); }
      return job.then(function (img) {
        if (!img) return null;
        var w = img.width || 0, h = img.height || 0;
        if (w < 40 || h < 40) return null;   // 忽略小图标/色块碎片
        var cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        var ctx = cv.getContext('2d');
        try {
          if (img.bitmap) ctx.drawImage(img.bitmap, 0, 0);
          else if (img.data) {
            var id = ctx.createImageData(w, h); id.data.set(img.data); ctx.putImageData(id, 0, 0);
          } else return null;
        } catch (e) { return null; }
        return canvasBlob(cv, 'image/png').then(function (b) { return b.arrayBuffer(); })
          .then(function (ab) { return { data: ab, w: w, h: h, x: item.x, y: item.y }; });
      }).catch(function () { return null; });
    })).then(function (arr) { return arr.filter(Boolean); });
    });
  }
  // 从操作符序列粗略推断图片在页面上的位置（cm 变换的平移量），用于把照片放回对应栏。
  function guessImagePos(op, idx) {
    var N = window.pdfjsLib.OPS;
    for (var j = Math.max(0, idx - 10); j < idx; j++) {
      var a = op.argsArray[j];
      if (op.fnArray[j] === N.transform && a && a.length >= 6) {
        return { x: Number(a[4]) || 0, y: Number(a[5]) || 0 };
      }
    }
    return { x: 0, y: 0 };
  }

  // 相邻行合并成一段：行距正常、缩进一致、非标题才合并，英文之间补空格
  function pdfTextParagraphs(lines) {
    var out = [];
    lines.forEach(function (ln) {
      var prev = out[out.length - 1], join = false;
      if (prev && !ln.heading && !prev.heading && ln.align === prev.align) {
        var gap = prev.lastY - ln.y;
        if (gap > prev.fs * 0.85 && gap < prev.fs * 2.2 && Math.abs(ln.x0 - prev.x0) < prev.fs * 0.9) join = true;
      }
      if (join) {
        var a = prev.text.charAt(prev.text.length - 1), b = ln.text.charAt(0);
        prev.text += (/[A-Za-z0-9]/.test(a) && /[A-Za-z0-9]/.test(b) ? ' ' : '') + ln.text;
        prev.lastY = ln.y;
      } else {
        out.push({ text: ln.text, fs: ln.fs, bold: ln.bold, align: ln.align, heading: ln.heading, x0: ln.x0, lastY: ln.y });
      }
    });
    return out;
  }

  function pdfWordParagraph(D, p) {
    var size = Math.max(18, Math.min(60, Math.round(p.fs * 2)));   // docx 字号单位：半磅
    var run = { text: p.text, size: size };
    if (p.bold || p.heading) run.bold = true;
    var opts = { children: [new D.TextRun(run)], spacing: { after: p.heading ? 180 : 90 } };
    if (p.heading === 1) opts.heading = D.HeadingLevel.HEADING_1;
    else if (p.heading === 2) opts.heading = D.HeadingLevel.HEADING_2;
    if (p.align === 'center') opts.alignment = D.AlignmentType.CENTER;
    else if (p.align === 'right') opts.alignment = D.AlignmentType.RIGHT || D.AlignmentType.END;
    return new D.Paragraph(opts);
  }

  function pdfToWordText() {
    var L = ensurePdfjs(), D = window.docx;
    if (!D) throw new Error('Word 生成库未加载，请刷新页面重试');
    status('正在读取 PDF 文字与图片…'); progress(8);
    return bufOf(picked[0]).then(function (buf) { return L.getDocument({ data: buf }).promise; }).then(function (pdf) {
      var jobs = [];
      for (var p = 1; p <= pdf.numPages; p++) {
        jobs.push(pdf.getPage(p).then(function (page) {
          var vp = page.getViewport({ scale: 1 });
          return Promise.all([page.getTextContent(), extractImages(page)]).then(function (r) {
            return { items: r[0].items || [], images: r[1] || [], w: vp.width, h: vp.height };
          });
        }));
      }
      return Promise.all(jobs);
    }).then(function (pages) {
      var chars = 0, imgTotal = 0;
      pages.forEach(function (pg) {
        pg.items.forEach(function (it) { chars += String(it.str || '').replace(/\s/g, '').length; });
        imgTotal += pg.images.length;
      });
      if (!chars && !imgTotal) {
        throw new Error('这份 PDF 没有可提取的文字（多半是扫描件或整页图片），转成 Word 也不会有文字。请改用「PDF → Word（图片版）」原样留存，或先做 OCR 识别。');
      }
      status('正在还原版面与顺序…'); progress(60);
      var children = [], blank = 0, dualCol = 0;
      pages.forEach(function (pg, pi) {
        var lines = pdfTextLines(pg.items, pg.w, pg.h);
        if (!lines.length && !pg.images.length) blank++;
        var ordered = orderLines(lines, pg.w);
        if (ordered.columns > 1) dualCol++;
        // 把图片按纵向位置插入到对应段落序列中（照片在顶部就排前面）
        var blocks = layoutBlocks(D, ordered, pg.images, pg.w);
        blocks.forEach(function (b) { children.push(b); });
        if (pi < pages.length - 1) children.push(new D.Paragraph({ children: [new D.PageBreak()] }));
      });
      var doc = new D.Document({ sections: [{ children: children }] });
      status('正在生成 Word…'); progress(85);
      return D.Packer.toBlob(doc).then(function (blob) {
        var notes = [];
        if (imgTotal) notes.push('已放回 ' + imgTotal + ' 张图片');
        if (dualCol) notes.push('已按双栏顺序重排');
        if (blank) notes.push('有 ' + blank + ' 页没有文字层');
        notes.push('底色、图标等矢量装饰无法带进 Word，要完全 1:1 请用图片版');
        return { blob: blob, ext: 'docx', note: notes.join('；') };
      });
    });
  }

  // 把一页的分栏文字段落 + 图片，组织成 docx 块。
  // 双栏：用 2 列表格左右并排（左栏放图片与文字，右栏放文字），贴近原版面且文字仍可编辑。
  // 单栏：图片按 y 位置插入文字流，退化为普通段落序列。
  function layoutBlocks(D, ordered, images, pageW) {
    var cols = ordered.columns;
    if (cols > 1) {
      // 用 _col 分组（splitColumns 已标记），左栏 0、右栏 1；两栏以上时把第 2 栏起都并入右栏
      var leftLines = ordered.lines.filter(function (l) { return l._col === 0; });
      var rightLines = ordered.lines.filter(function (l) { return l._col !== 0; });
      var leftParas = pdfTextParagraphs(leftLines), rightParas = pdfTextParagraphs(rightLines);
      var leftKids = [], rightKids = [];
      // 图片按横向位置归栏（照片在左栏就放左边），放到所属栏最前
      var mid = pageW / 2;
      images.forEach(function (img) {
        var para = new D.Paragraph({
          children: [new D.ImageRun({ data: img.data, transformation: fitImg(img.w, img.h, 160), type: 'png' })],
          spacing: { after: 120 }
        });
        (img.x && img.x >= mid ? rightKids : leftKids).push(para);
      });
      leftParas.forEach(function (p) { leftKids.push(pdfWordParagraph(D, p)); });
      rightParas.forEach(function (p) { rightKids.push(pdfWordParagraph(D, p)); });
      var table = new D.Table({
        width: { size: 100, type: D.WidthType.PERCENTAGE },
        columnWidths: [4000, 5000],
        rows: [new D.TableRow({
          cantSplit: true,
          children: [
            new D.TableCell({ children: leftKids, verticalAlign: D.VerticalAlign.TOP, margins: { right: 100 } }),
            new D.TableCell({ children: rightKids, verticalAlign: D.VerticalAlign.TOP, margins: { left: 100 } })
          ]
        })]
      });
      return [table];
    }
    // 单栏：图片集中排在最前，随后是段落
    var kids = [];
    images.forEach(function (img) {
      kids.push(new D.Paragraph({
        children: [new D.ImageRun({ data: img.data, transformation: fitImg(img.w, img.h, 300), type: 'png' })],
        spacing: { after: 160 }
      }));
    });
    pdfTextParagraphs(ordered.lines).forEach(function (p) { kids.push(pdfWordParagraph(D, p)); });
    return kids;
  }
  function fitImg(w, h, maxW) {
    var scale = Math.min(1, maxW / w);
    return { width: Math.round(w * scale), height: Math.round(h * scale) };
  }

  // PDF → Word 图片版：只在用户主动选「图片版」时用，每页一张图，文字不可编辑
  function pdfToWordImage(scale) {
    var L = ensurePdfjs();
    status('正在逐页渲染…'); progress(6);
    return bufOf(picked[0]).then(function (buf) { return L.getDocument({ data: buf }).promise; }).then(function (pdf) {
      var jobs = [];
      for (var i = 1; i <= pdf.numPages; i++) jobs.push(pdf.getPage(i).then(function (page) { return renderPage(page, scale); }));
      var done = 0;
      return Promise.all(jobs.map(function (j) { return j.then(function (r) { done++; progress(5 + Math.round(done / jobs.length * 60)); status('正在处理第 ' + done + ' / ' + jobs.length + ' 页'); return r; }); }))
        .then(function (results) {
          status('正在生成 Word…'); progress(75);
          var D = window.docx;
          if (!D) throw new Error('Word 生成库未加载');
          var children = [];
          // 按页顺序转图片，Promise.all 保持数组顺序，避免页序错乱
          return Promise.all(results.map(function (cv) {
            return canvasBlob(cv, 'image/png').then(function (b) { return b.arrayBuffer(); });
          })).then(function (buffers) {
            buffers.forEach(function (ab, i) {
              var cv = results[i];
              children.push(new D.Paragraph({
                children: [new D.ImageRun({ data: ab, transformation: { width: 620, height: Math.round(620 * cv.height / cv.width) }, type: 'png' })],
                spacing: { after: 200 }
              }));
              if (i < buffers.length - 1) children.push(new D.Paragraph({ children: [new D.PageBreak()] }));
            });
            var doc = new D.Document({ sections: [{ children: children }] });
            return D.Packer.toBlob(doc).then(function (blob) {
              return { blob: blob, ext: 'docx', note: '图片版每页是图片，文字不能编辑；要改文字请选「PDF → Word（可编辑）」' };
            });
          });
        });
    });
  }

  // Word(DOCX) → PDF
  // 文字版：mammoth 解析成语义 HTML，交给浏览器原生打印排版。
  //   优点：文字可搜索/可复制、分页不断行、标题/列表/表格/图片最自然。
  //   操作：在弹出的打印窗口里把目标选成「另存为 PDF」。
  // 图片版：仍直接下载，但按 HTML 元素重新分页，不再把整篇文档截成长图再切。
  var TQ_PRINT_CSS = [
    '@page{size:A4;margin:18mm 16mm;}',
    'html,body{margin:0;padding:0;}',
    'body{font:12pt/1.65 "Microsoft YaHei","PingFang SC",SimSun,serif;color:#111;background:#fff;}',
    'h1,h2,h3,h4{page-break-after:avoid;break-after:avoid;color:#111;line-height:1.35;margin:1.1em 0 .55em;}',
    'h1{font-size:22pt}h2{font-size:18pt}h3{font-size:15pt}h4{font-size:13pt}',
    'p,li,blockquote{orphans:3;widows:3;margin:.35em 0;}',
    'ul,ol{padding-left:1.7em;}li{page-break-inside:avoid;break-inside:avoid;}',
    'table{width:100%;border-collapse:collapse;page-break-inside:auto;}',
    'tr,td,th{page-break-inside:avoid;break-inside:avoid;}',
    'td,th{border:1px solid #bbb;padding:5px 7px;vertical-align:top;}',
    'img{max-width:100%;max-height:9in;height:auto;}',
    'a{color:#111;text-decoration:none;}',
    'blockquote{border-left:3px solid #ccc;padding-left:12px;color:#444;}'
  ].join('');
  function waitImages(root) {
    var imgs = Array.prototype.slice.call(root.querySelectorAll('img'));
    return Promise.all(imgs.map(function (img) {
      if (img.complete) return Promise.resolve();
      return new Promise(function (res) { img.onload = img.onerror = res; });
    }));
  }
  function wordToPdf() {
    var sel = $('#cvWordMode');
    return (sel && sel.value === 'image') ? wordToPdfImage(parseFloat($('#cvScale').value) || 1.8) : wordToPdfPrint();
  }
  function wordToPdfPrint() {
    var mm = window.mammoth;
    if (!mm) throw new Error('Word 解析库未加载，请刷新页面重试');
    status('正在解析 Word 内容…'); progress(10);
    return bufOf(picked[0]).then(function (buf) { return mm.convertToHtml({ arrayBuffer: buf }); }).then(function (r) {
      var html = r.value || '<p>（文档无内容）</p>';
      var frame = document.getElementById('tq-print-frame');
      if (!frame) {
        frame = document.createElement('iframe');
        frame.id = 'tq-print-frame';
        frame.title = '打印预览';
        frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;opacity:0;pointer-events:none;';
        document.body.appendChild(frame);
      }
      var d = frame.contentDocument || (frame.contentWindow && frame.contentWindow.document);
      if (!d) throw new Error('无法打开打印预览，请允许弹出窗口后重试');
      var printHtml = '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(baseName(picked[0].name)) + '.pdf</title><style>' + TQ_PRINT_CSS + '</style></head><body>' + html +
        '<script>(function(){var p=window.parent;if(p&&typeof p.__TQ_PRINT_HOOK==="function"){p.__TQ_PRINT_HOOK(document.body.innerText);}else{window.focus();window.print();}})();<\/script></body></html>';
      d.open(); d.write(printHtml); d.close();
      return {
        printed: true,
        note: '已打开浏览器打印窗口：目标选「另存为 PDF」即可得到文字可搜索版；标题、表格、图片与分页由浏览器原生排版'
      };
    });
  }
  function wordToPdfImage(scale) {
    var mm = window.mammoth;
    if (!mm || !window.html2canvas || !window.jspdf) throw new Error('Word 解析或 PDF 生成库未加载');
    status('正在解析 Word 内容…'); progress(8);
    return bufOf(picked[0]).then(function (buf) { return mm.convertToHtml({ arrayBuffer: buf }); }).then(function (r) {
      var holder = document.createElement('div');
      holder.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;box-sizing:border-box;background:#fff;color:#111;font:14px/1.7 "Microsoft YaHei",SimSun,sans-serif;padding:56px;z-index:-1;';
      holder.innerHTML = r.value || '<p>（文档无内容）</p>';
      document.body.appendChild(holder);
      function clean() { if (holder.parentNode) holder.parentNode.removeChild(holder); pageEls.forEach(function (el) { if (el.parentNode) el.parentNode.removeChild(el); }); }
      var pageEls = [];
      return waitImages(holder).then(function () {
        var contentH = 1123 - 56 * 2, pages = [], cur = null;
        function makePage() {
          var el = document.createElement('div'), inner = document.createElement('div');
          el.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1123px;box-sizing:border-box;background:#fff;padding:56px;overflow:hidden;';
          inner.style.cssText = 'height:' + contentH + 'px;overflow:hidden;';
          el.appendChild(inner); pageEls.push(el);
          return { el: el, content: inner };
        }
        Array.prototype.slice.call(holder.children).forEach(function (el) {
          if (!cur) cur = makePage();
          var clone = el.cloneNode(true);
          if (clone.tagName === 'IMG') { clone.style.maxWidth = '100%'; clone.style.height = 'auto'; }
          cur.content.appendChild(clone);
          if (cur.content.scrollHeight > contentH && cur.content.children.length > 1) {
            cur.content.removeChild(clone);
            cur = makePage(); cur.content.appendChild(clone);
          }
        });
        if (!pageEls.length) pageEls.push(makePage().el);
        pageEls.forEach(function (el) { document.body.appendChild(el); });
        return Promise.all(pageEls.map(function (el, i) {
          status('正在排版第 ' + (i + 1) + ' / ' + pageEls.length + ' 页');
          progress(12 + Math.round((i + 1) / pageEls.length * 60));
          return window.html2canvas(el, { scale: scale, backgroundColor: '#ffffff', useCORS: true });
        }));
      }).then(function (cvs) {
        status('正在生成 PDF…'); progress(80);
        var pdf = new window.jspdf.jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
        var pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
        cvs.forEach(function (cv, i) {
          if (i) pdf.addPage();
          pdf.addImage(cv.toDataURL('image/jpeg', 0.94), 'JPEG', 0, 0, pw, ph, undefined, 'FAST');
          pdf.setFontSize(9); pdf.setTextColor(150); pdf.text(String(i + 1), pw - 24, ph - 16);
        });
        clean();
        return { blob: pdf.output('blob'), ext: 'pdf', note: '图片版按元素重新分页后直接下载；要文字可搜索请改用文字版' };
      }).catch(function (e) { clean(); throw e; });
    });
  }

  // PDF → PPT
  // 可编辑内容版：按原页坐标还原文字框与位图，文字在 PPT 里可直接改。
  // 页面图片版：每页整页渲染成图片铺满幻灯片，完全保留原样但文字不可编辑。
  function pdfToPpt(scale) {
    var sel = $('#cvPptMode');
    return (sel && sel.value === 'image') ? pdfToPptImage(scale) : pdfToPptEditable(scale);
  }
  function abToDataUrl(ab, type) {
    var bytes = new Uint8Array(ab || []), parts = [], chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      parts.push(String.fromCharCode.apply(null, Array.prototype.slice.call(bytes.subarray(i, i + chunk))));
    }
    return 'data:' + (type || 'image/png') + ';base64,' + btoa(parts.join(''));
  }
  function pdfToPptEditable(scale) {
    var L = ensurePdfjs(), P = window.PptxGenJS;
    if (!P) throw new Error('PPT 生成库未加载');
    status('正在读取 PDF 文字与图片…'); progress(6);
    return bufOf(picked[0]).then(function (buf) { return L.getDocument({ data: buf }).promise; }).then(function (pdf) {
      return pdf.getPage(1).then(function (p) {
        var vp = p.getViewport({ scale: 1 });
        return { pdf: pdf, first: { w: vp.width, h: vp.height } };
      });
    }).then(function (info) {
      var pdf = info.pdf, slideW = 10, slideH = slideW * info.first.h / info.first.w;
      if (!isFinite(slideH) || slideH <= 0) { slideW = 13.333; slideH = 7.5; }
      slideH = Math.round(slideH * 100) / 100;
      var pptx = new P();
      pptx.defineLayout({ name: 'PDF_PAGE', width: slideW, height: slideH });
      pptx.layout = 'PDF_PAGE';
      var jobs = [];
      for (var i = 1; i <= pdf.numPages; i++) {
        (function (idx) {
          jobs.push(pdf.getPage(idx).then(function (page) {
            var vp = page.getViewport({ scale: 1 });
            return Promise.all([page.getTextContent(), extractImages(page)]).then(function (r) {
              var k = Math.min(slideW / vp.width, slideH / vp.height);
              progress(8 + Math.round(idx / pdf.numPages * 55));
              status('正在读取第 ' + idx + ' / ' + pdf.numPages + ' 页');
              return {
                k: k, ox: (slideW - vp.width * k) / 2, oy: (slideH - vp.height * k) / 2,
                pageH: vp.height, images: r[1] || [],
                lines: pdfTextLines(r[0].items || [], vp.width, vp.height)
              };
            });
          }));
        })(i);
      }
      // 先把每页数据读完，再按顺序建幻灯片，避免页面乱序
      return Promise.all(jobs).then(function (pages) {
        var totalChars = 0, totalImages = 0;
        pages.forEach(function (pg, pi) {
          var slide = pptx.addSlide();
          slide.background = { color: 'FFFFFF' };
          // 先放图片，再放文字，保证文字不被照片盖住
          pg.images.forEach(function (img) {
            var iw = Math.min(2.4, Math.max(0.4, img.w / 96));
            var ih = iw * img.h / img.w;
            var px = pg.ox + (Number(img.x) || 0) * pg.k;
            var py = pg.oy + (pg.pageH - (Number(img.y) || 0)) * pg.k - ih;
            slide.addImage({
              data: abToDataUrl(img.data, 'image/png'),
              x: Math.max(0, Math.min(slideW - 0.1, px)), y: Math.max(0, Math.min(slideH - 0.1, py)),
              w: Math.min(iw, slideW), h: Math.min(ih, slideH)
            });
          });
          pg.lines.forEach(function (ln) {
            totalChars += ln.text.length;
            var pt = Math.max(7, Math.min(54, Math.round(ln.fs * pg.k * 72 * 10) / 10));
            var h = Math.max(0.2, pt * 1.45 / 72);
            var x = pg.ox + ln.x0 * pg.k;
            var y = pg.oy + (pg.pageH - ln.y) * pg.k - h * 0.88;
            var w = Math.max(0.45, ((ln.x1 || ln.x0) - ln.x0) * pg.k + 0.2);
            slide.addText(ln.text, {
              x: Math.max(0, x), y: Math.max(0, y),
              w: Math.min(w, slideW), h: h,
              fontSize: pt, fontFace: 'Microsoft YaHei', bold: !!ln.bold, color: '1A1A1A',
              align: ln.align === 'center' ? 'center' : (ln.align === 'right' ? 'right' : 'left'),
              margin: 0, breakLine: false, fit: 'shrink', valign: 'mid'
            });
          });
          totalImages += pg.images.length;
          progress(65 + Math.round((pi + 1) / pages.length * 12));
        });
        return { pptx: pptx, chars: totalChars, images: totalImages, pages: pdf.numPages };
      });
    }).then(function (r) {
      if (!r.chars) {
        status('PDF 没有文字层，已自动改用页面图片版…');
        return pdfToPptImage(scale).then(function (x) {
          x.note = '原 PDF 没有文字层，已自动按页面图片版生成；文字不可编辑，需要编辑请先 OCR';
          return x;
        });
      }
      status('正在生成 PPT…'); progress(80);
      return r.pptx.write({ outputType: 'blob' }).then(function (blob) {
        return {
          blob: blob, ext: 'pptx',
          note: '已还原 ' + r.pages + ' 页文字框' + (r.images ? '与 ' + r.images + ' 张图片' : '') + '，文字可直接修改；矢量底色/图标不作为可编辑对象'
        };
      });
    });
  }
  function pdfToPptImage(scale) {
    var L = ensurePdfjs(), P = window.PptxGenJS;
    if (!P) throw new Error('PPT 生成库未加载');
    status('正在逐页渲染…'); progress(6);
    return bufOf(picked[0]).then(function (buf) { return L.getDocument({ data: buf }).promise; }).then(function (pdf) {
      var jobs = [], done = 0;
      for (var i = 1; i <= pdf.numPages; i++) jobs.push(pdf.getPage(i));
      return Promise.all(jobs.map(function (j) { return j.then(function (page) {
        done++; progress(5 + Math.round(done / jobs.length * 60)); status('正在处理第 ' + done + ' / ' + jobs.length + ' 页');
        return renderPage(page, scale);
      }); })).then(function (cvs) {
        status('正在生成 PPT…'); progress(80);
        var pptx = new P();
        pptx.defineLayout({ name: 'PAGE', width: 13.333, height: 7.5 });
        pptx.layout = 'PAGE';
        cvs.forEach(function (cv) {
          var s = pptx.addSlide();
          s.background = { color: 'FFFFFF' };
          var ratio = cv.width / cv.height, w = 13.333, h = w / ratio;
          if (h > 7.5) { h = 7.5; w = h * ratio; }
          s.addImage({ data: canvasData(cv, 0.94), x: (13.333 - w) / 2, y: (7.5 - h) / 2, w: w, h: h });
        });
        return pptx.write({ outputType: 'blob' }).then(function (blob) {
          return { blob: blob, ext: 'pptx', note: '页面图片版每页是图片，文字不可编辑；要改文字请用可编辑内容版' };
        });
      });
    });
  }

  // PDF → 图片（逐页 PNG，多页打包 ZIP）
  function pdfToImages(scale) {
    var L = ensurePdfjs(), JSZ = window.JSZip;
    if (!JSZ) throw new Error('打包库未加载');
    return bufOf(picked[0]).then(function (buf) { return L.getDocument({ data: buf }).promise; }).then(function (pdf) {
      var jobs = [], done = 0;
      for (var i = 1; i <= pdf.numPages; i++) jobs.push(pdf.getPage(i));
      return Promise.all(jobs.map(function (j) { return j.then(function (page) {
        done++; status('正在渲染第 ' + done + ' / ' + jobs.length + ' 页');
        return renderPage(page, scale);
      }); })).then(function (cvs) {
        status('正在打包图片…'); progress(75);
        var zip = new JSZ();
        var base = baseName(picked[0].name);
        return Promise.all(cvs.map(function (cv, i) {
          return canvasBlob(cv, 'image/png').then(function (b) { zip.file(base + '_第' + (i + 1) + '页.png', b); });
        })).then(function () { return zip.generateAsync({ type: 'blob' }); });
      }).then(function (blob) { return { blob: blob, ext: 'zip' }; });
    });
  }

  // 图片 → PDF（按原比例适配 A4，多图多页）
  function imagesToPdf() {
    var J = window.jspdf;
    if (!J) throw new Error('PDF 生成库未加载');
    var pdf = new J.jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    var pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
    var chain = Promise.resolve();
    picked.forEach(function (f, i) {
      chain = chain.then(function () {
        status('正在处理第 ' + (i + 1) + ' / ' + picked.length + ' 张图片');
        progress(5 + Math.round((i + 1) / picked.length * 80));
        return loadImage(f).then(function (img) {
          if (i) pdf.addPage();
          var w = pw - 40, h = img.height * w / img.width;
          if (h > ph - 40) { h = ph - 40; w = h * img.width / img.height; }
          pdf.addImage(img.data, 'JPEG', (pw - w) / 2, (ph - h) / 2, w, h, undefined, 'FAST');
        });
      });
    });
    return chain.then(function () { return { blob: pdf.output('blob'), ext: 'pdf' }; });
  }
  function loadImage(file) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () {
        var im = new Image();
        im.onload = function () {
          var cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
          cv.getContext('2d').fillStyle = '#fff'; cv.getContext('2d').fillRect(0, 0, cv.width, cv.height);
          cv.getContext('2d').drawImage(im, 0, 0);
          res({ width: im.width, height: im.height, data: cv.toDataURL('image/jpeg', 0.94) });
        };
        im.onerror = rej; im.src = fr.result;
      };
      fr.onerror = rej; fr.readAsDataURL(file);
    });
  }

  window.TQNativePdf = { render: render };
})();
