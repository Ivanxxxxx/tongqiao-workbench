/* 统侨科工作台 · 格式转换工具 v10
 * PDF ⇄ Word / PPT / 图片，纯浏览器本地处理，文件不上传、不联网。
 * 依赖（本地 vendor/pdf）：pdf.js、jsPDF、docx、mammoth、pptxgenjs、html2canvas、JSZip。
 */
(function () {
  'use strict';
  var MODES = [
    { id: 'pdf2word', name: 'PDF → Word', desc: '保留版面，逐页转成可编辑文档中的图片', icon: 'W', accept: '.pdf', multi: false, out: 'docx' },
    { id: 'pdf2wordtext', name: 'PDF → Word（文字版）', desc: '提取可复制文字，适合要改内容的公文', icon: 'T', accept: '.pdf', multi: false, out: 'docx' },
    { id: 'word2pdf', name: 'Word → PDF', desc: 'DOCX 转 PDF，保留标题、列表、表格与图片', icon: 'P', accept: '.docx', multi: false, out: 'pdf' },
    { id: 'pdf2ppt', name: 'PDF → PPT', desc: '每页 PDF 转一页幻灯片，直接汇报用', icon: 'S', accept: '.pdf', multi: false, out: 'pptx' },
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
    var scale = parseFloat($('#cvScale').value) || 1.8;
    var fn = {
      pdf2word: function () { return pdfToWord(scale, false); },
      pdf2wordtext: function () { return pdfToWord(scale, true); },
      word2pdf: wordToPdf,
      pdf2ppt: function () { return pdfToPpt(scale); },
      pdf2img: function () { return pdfToImages(scale); },
      img2pdf: imagesToPdf
    }[mode.id];
    fn().then(function (r) {
      finish(r.blob, r.ext, r.name);
    }).catch(function (err) {
      status('转换失败：' + (err && err.message ? err.message : err));
      toast('转换失败，请看下方提示');
      console.error(err);
    }).then(function () { busy = false; $('#cvGo').disabled = false; });
  }

  // PDF → Word（图片版保真 / 文字版可编辑）
  function pdfToWord(scale, textMode) {
    var L = ensurePdfjs();
    return bufOf(picked[0]).then(function (buf) { return L.getDocument({ data: buf }).promise; }).then(function (pdf) {
      var jobs = [];
      if (textMode) {
        for (var p = 1; p <= pdf.numPages; p++) jobs.push(pdf.getPage(p).then(function (page) { return page.getTextContent(); }));
      } else {
        for (var i = 1; i <= pdf.numPages; i++) jobs.push(pdf.getPage(i).then(function (page) { return renderPage(page, scale); }));
      }
      var done = 0;
      return Promise.all(jobs.map(function (j) { return j.then(function (r) { done++; progress(5 + Math.round(done / jobs.length * 60)); status('正在处理第 ' + done + ' / ' + jobs.length + ' 页'); return r; }); }))
        .then(function (results) {
          status('正在生成 Word…'); progress(75);
          var D = window.docx;
          if (!D) throw new Error('Word 生成库未加载');
          var children = [], ready;
          if (textMode) {
            results.forEach(function (tc, pi) {
              var lines = [], lastY = null, cur = '';
              (tc.items || []).forEach(function (it) {
                var y = Math.round(it.transform[5]);
                if (lastY !== null && Math.abs(y - lastY) > 4) { if (cur.trim()) lines.push(cur.trim()); cur = ''; }
                cur += it.str; lastY = y;
              });
              if (cur.trim()) lines.push(cur.trim());
              lines.forEach(function (line) {
                children.push(new D.Paragraph({ children: [new D.TextRun(line)], spacing: { after: 120 } }));
              });
              if (pi < results.length - 1) children.push(new D.Paragraph({ children: [new D.PageBreak()] }));
            });
            ready = Promise.resolve();
          } else {
            // 按页顺序转图片，Promise.all 保持数组顺序，避免页序错乱
            ready = Promise.all(results.map(function (cv) {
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
            });
          }
          return ready.then(function () {
            var doc = new D.Document({ sections: [{ children: children }] });
            return D.Packer.toBlob(doc).then(function (blob) { return { blob: blob, ext: 'docx' }; });
          });
        });
    });
  }

  // Word(DOCX) → PDF：mammoth 转 HTML → html2canvas 截图 → jsPDF 分页
  function wordToPdf() {
    var mm = window.mammoth;
    if (!mm || !window.html2canvas || !window.jspdf) throw new Error('Word 解析或 PDF 生成库未加载');
    return bufOf(picked[0]).then(function (buf) { return mm.convertToHtml({ arrayBuffer: buf }); }).then(function (r) {
      var holder = document.createElement('div');
      holder.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;background:#fff;color:#222;font:14px/1.7 "Microsoft YaHei",sans-serif;padding:48px 56px;z-index:-1;';
      holder.innerHTML = r.value || '<p>（文档无内容）</p>';
      document.body.appendChild(holder);
      return window.html2canvas(holder, { scale: 1.6, backgroundColor: '#ffffff', useCORS: true }).then(function (cv) {
        document.body.removeChild(holder);
        status('正在生成 PDF…'); progress(80);
        var pdf = new window.jspdf.jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
        var pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
        var img = cv.toDataURL('image/jpeg', 0.94), iw = pw - 40, ih = cv.height * iw / cv.width;
        var pageH = ph - 40, offset = 0, first = true;
        while (offset < ih) {
          if (!first) pdf.addPage();
          pdf.addImage(img, 'JPEG', 20, 20 - offset, iw, ih, undefined, 'FAST');
          offset += pageH; first = false;
          if (ih <= pageH) break;
        }
        return { blob: pdf.output('blob'), ext: 'pdf' };
      }).catch(function (e) { document.body.removeChild(holder); throw e; });
    });
  }

  // PDF → PPT（每页一张图）
  function pdfToPpt(scale) {
    var L = ensurePdfjs(), P = window.PptxGenJS;
    if (!P) throw new Error('PPT 生成库未加载');
    return bufOf(picked[0]).then(function (buf) { return L.getDocument({ data: buf }).promise; }).then(function (pdf) {
      var jobs = [];
      for (var i = 1; i <= pdf.numPages; i++) jobs.push(pdf.getPage(i));
      var done = 0;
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
          var ratio = cv.width / cv.height, w = 13.333, h = w / ratio;
          if (h > 7.5) { h = 7.5; w = h * ratio; }
          s.addImage({ data: canvasData(cv, 0.94), x: (13.333 - w) / 2, y: (7.5 - h) / 2, w: w, h: h });
        });
        return pptx.write({ outputType: 'blob' }).then(function (blob) { return { blob: blob, ext: 'pptx' }; });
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
