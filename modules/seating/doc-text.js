/*!
 * TQDocText —— 把 .doc / .wps / .rtf（以及伪装成 .doc 的 HTML、纯文本）读成纯文字。
 *
 * 为什么需要它：排座工具的「上传名单」原生只吃 .docx / .xlsx / .csv / .txt，
 * .doc 和 .wps 是 OLE 复合文档，会被当成表格去解析，直接失败。
 *
 * 做法：真解析 OLE 结构 → WordDocument 流的 FIB + piece table，
 * 拿到正文（含 tab 分段），产出跟 .docx 分支完全一样的纯文本。
 * 解析不了再走「抢救式」扫描，最后兜底 RTF / HTML / 纯文本。
 *
 * 纯 JS、零依赖、不联网、不上传。
 */
(function (root) {
  'use strict';

  function u16(d, o) { return d[o] | (d[o + 1] << 8); }
  function u32(d, o) { return (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0; }

  /* ==================== CFB（OLE2 复合文档） ==================== */
  function cfb(d) {
    if (!(d[0] === 0xD0 && d[1] === 0xCF && d[2] === 0x11 && d[3] === 0xE0)) throw new Error('不是 OLE 文档');

    var ss = 1 << u16(d, 30);
    var mss = 1 << u16(d, 32);
    if (!ss || !mss) throw new Error('OLE 头部异常');
    var cutoff = u32(d, 56);
    var dirStart = u32(d, 48);
    var miniFatStart = u32(d, 60);
    var difatStart = u32(d, 68);
    var difatCount = u32(d, 72);

    function secOff(sid) { return (sid + 1) * ss; }

    // DIFAT：先 109 个内置项，再沿链读扩展项
    var difat = [], i;
    for (i = 0; i < 109; i++) {
      var v = u32(d, 76 + i * 4);
      if (v === 0xFFFFFFFF) break;
      difat.push(v);
    }
    var ds = difatStart, guard = 0;
    while (ds !== 0xFFFFFFFF && ds !== 0xFFFFFFFE && guard++ < 4096) {
      var base = secOff(ds);
      if (base + ss > d.length) break;
      for (i = 0; i < ss / 4 - 1; i++) {
        var s2 = u32(d, base + i * 4);
        if (s2 === 0xFFFFFFFF) break;
        difat.push(s2);
      }
      ds = u32(d, base + ss - 4);
    }

    var fat = [];
    difat.forEach(function (sid) {
      var b = secOff(sid);
      if (b + ss > d.length) return;
      for (var k = 0; k < ss / 4; k++) fat.push(u32(d, b + k * 4));
    });
    if (!fat.length) throw new Error('OLE 分配表缺失');

    function chain(start, table) {
      var out = [], s = start, n = 0;
      while (s !== 0xFFFFFFFF && s !== 0xFFFFFFFE && n++ < 500000) {
        out.push(s);
        s = table[s];
        if (s === undefined) break;
      }
      return out;
    }

    function readChain(start, size) {
      var secs = chain(start, fat);
      var buf = new Uint8Array(secs.length * ss);
      for (var k = 0; k < secs.length; k++) {
        var o = secOff(secs[k]);
        if (o + ss > d.length) break;
        buf.set(d.subarray(o, o + ss), k * ss);
      }
      return size != null ? buf.subarray(0, Math.min(size, buf.length)) : buf;
    }

    var dirBuf = readChain(dirStart);
    var entries = [];
    for (var off = 0; off + 128 <= dirBuf.length; off += 128) {
      var nlen = u16(dirBuf, off + 64);
      var name = '';
      for (var c = 0; c + 1 < nlen && c < 64; c += 2) {
        var cc = u16(dirBuf, off + c);
        if (cc) name += String.fromCharCode(cc);
      }
      entries.push({ name: name, type: dirBuf[off + 66], start: u32(dirBuf, off + 116), size: u32(dirBuf, off + 120) });
    }

    var rootEntry = entries.filter(function (e) { return e.type === 5; })[0];
    var miniStream = rootEntry ? readChain(rootEntry.start, rootEntry.size) : new Uint8Array(0);
    var miniFat = [];
    if (miniFatStart !== 0xFFFFFFFF && miniFatStart !== 0xFFFFFFFE) {
      var mfb = readChain(miniFatStart);
      for (var mi = 0; mi + 4 <= mfb.length; mi += 4) miniFat.push(u32(mfb, mi));
    }

    function stream(name) {
      var e = entries.filter(function (x) { return x.type === 2 && x.name === name; })[0];
      if (!e || !e.size) return null;
      if (e.size < cutoff && miniFat.length) {
        var secs = chain(e.start, miniFat);
        var out = new Uint8Array(secs.length * mss);
        for (var k = 0; k < secs.length; k++) {
          var o = secs[k] * mss;
          if (o + mss > miniStream.length) break;
          out.set(miniStream.subarray(o, o + mss), k * mss);
        }
        return out.subarray(0, Math.min(e.size, out.length));
      }
      return readChain(e.start, e.size);
    }

    function findStream(re) {
      var e = entries.filter(function (x) { return x.type === 2 && re.test(x.name); })[0];
      return e ? stream(e.name) : null;
    }

    return { entries: entries, stream: stream, findStream: findStream };
  }

  function utf16le(d) {
    var n = d.length >> 1, s = '', CH = 8192;
    if (n <= 0) return '';
    var src = new Uint16Array(d.buffer, d.byteOffset, n);
    for (var i = 0; i < n; i += CH) {
      s += String.fromCharCode.apply(null, Array.prototype.slice.call(src.subarray(i, Math.min(n, i + CH))));
    }
    return s;
  }

  function decode(d, enc) {
    try { return new TextDecoder(enc || 'utf-8').decode(d); } catch (e) { return utf16le(d); }
  }

  /* ==================== Word 97-2003 正文 ==================== */
  function wordText(d) {
    var f = cfb(d);
    var wd = f.stream('WordDocument') || f.stream('WpsDocument') || f.findStream(/^WordDocument$|^WpsDocument$/);
    if (!wd) throw new Error('缺少 WordDocument 流');
    if (u16(wd, 0) !== 0xA5EC && u16(wd, 0) !== 0xA5DC) throw new Error('不是 Word 文档');

    var flags = u16(wd, 10);
    if (flags & 0x0100) throw new Error('文档设了打开密码');

    var tbl = f.stream((flags & 0x0200) ? '1Table' : '0Table') || f.stream('1Table') || f.stream('0Table');
    if (!tbl) throw new Error('缺少 Table 流');

    var ccpText = u32(wd, 0x4C);
    var fcClx = u32(wd, 0x01A2);
    var lcbClx = u32(wd, 0x01A6);
    if (!lcbClx || fcClx + lcbClx > tbl.length) throw new Error('正文索引缺失');

    var clx = tbl.subarray(fcClx, fcClx + lcbClx);
    var p = 0;
    while (p < clx.length && clx[p] === 0x01) p += 3 + u16(clx, p + 1);   // 跳过 Prc 块
    if (clx[p] !== 0x02) throw new Error('正文索引格式异常');
    p += 1;
    var lcb = u32(clx, p); p += 4;
    var plc = clx.subarray(p, p + lcb);
    var n = (lcb - 4) / 12;
    if (!(n > 0) || n % 1 !== 0) throw new Error('正文片段数异常');

    var cps = new Uint32Array(n + 1);
    for (var i = 0; i <= n; i++) cps[i] = u32(plc, i * 4);

    var parts = [];
    for (var k = 0; k < n; k++) {
      // aCP 占 (n+1)*4 字节，aPcd 从其后开始；Pcd = flags(2) + fc(4) + prm(2)
      var pcd = (n + 1) * 4 + k * 8;
      var fc = u32(plc, pcd + 2);
      var compressed = (fc & 0x40000000) !== 0;
      var start = compressed ? (fc & 0x3FFFFFFF) / 2 : (fc & 0x3FFFFFFF);
      var len = cps[k + 1] - cps[k];
      if (!len || len > 0x1000000) continue;
      if (compressed) parts.push(decode(wd.subarray(start, start + len), 'windows-1252'));
      else parts.push(utf16le(wd.subarray(start, start + len * 2)));
    }

    var text = parts.join('');
    if (ccpText && text.length > ccpText) text = text.slice(0, ccpText);

    // Word 控制字符：\r 段落、\x07 单元格/行结束、\x0b 软换行、\x0c 分页
    return clean(text);
  }

  function clean(text) {
    return String(text)
      .replace(/\x07\x07/g, '\n')
      .replace(/\x07/g, '\t')
      .replace(/[\r\x0b\x0c]/g, '\n')
      .replace(/[\x00-\x08\x0e-\x1f]/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]+\n/g, '\n')
      .trim();
  }

  /* ==================== 兜底：从 OLE 里抢救可读字符 ==================== */
  function salvage(d) {
    var f = cfb(d);
    var buf = f.stream('WordDocument') || f.stream('WpsDocument') || f.stream('Text') ||
      f.stream('1Table') || f.stream('0Table');
    if (!buf) return '';
    var out = [], run = '';
    for (var p = 0; p + 1 < buf.length; p += 2) {
      var code = buf[p] | (buf[p + 1] << 8);
      var ok = (code >= 0x4E00 && code <= 0x9FFF) || (code >= 0x3000 && code <= 0x303F) ||
        code === 9 || code === 10 || code === 13 || code === 32 ||
        (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5A) ||
        (code >= 0x61 && code <= 0x7A) || (code >= 0xFF00 && code <= 0xFF5E);
      if (ok) run += String.fromCharCode(code);
      else {
        if (run.length >= 4) out.push(run);
        run = '';
      }
    }
    if (run.length >= 4) out.push(run);
    return clean(out.join('\n'));
  }

  /* ==================== RTF ==================== */
  function rtfText(raw) {
    var s = raw, out = '', i = 0, n = s.length;
    var depth = 0, skipAt = -1, alts = 0, uc = 1;
    var IGNORE = {
      fonttbl: 1, colortbl: 1, expandedcolortbl: 1, stylesheet: 1, info: 1, pict: 1, object: 1,
      header: 1, footer: 1, headerl: 1, footerl: 1, headerf: 1, footerf: 1, footnote: 1,
      themedata: 1, datastore: 1, listtable: 1, listoverridetable: 1, rsidtbl: 1, generator: 1,
      xmlnstbl: 1, filetbl: 1, revtbl: 1, pgdsctbl: 1, mmathPr: 1, fldinst: 1
    };
    var bytes = [];

    function flush() {
      if (!bytes.length) return;
      out += decode(new Uint8Array(bytes), 'gbk');
      bytes = [];
    }

    while (i < n) {
      var ch = s[i];

      if (ch === '{') { depth++; i++; continue; }
      if (ch === '}') {
        if (skipAt >= 0 && depth === skipAt) skipAt = -1;   // 跳出被忽略的组
        depth--; flush(); i++; continue;
      }

      if (ch === '\\') {
        var nx = s[i + 1];
        if (nx === '\r' || nx === '\n') { flush(); out += '\n'; i += 2; continue; }  // \<换行> = \par
        if (nx === '\\' || nx === '{' || nx === '}') { flush(); out += nx; i += 2; continue; }
        if (nx === "'") {
          if (skipAt < 0) bytes.push(parseInt(s.substr(i + 2, 2), 16) || 0);
          i += 4; continue;
        }
        if (nx === '*') { skipAt = depth; i += 2; continue; }                        // {\* ...} 目标组
        var m = /^\\([a-zA-Z]+)(-?\d+)?\s?/.exec(s.slice(i, i + 40));
        if (m) {
          var w = m[1], arg = m[2] != null ? parseInt(m[2], 10) : null;
          i += m[0].length;
          if (skipAt < 0) {
            if (IGNORE[w]) skipAt = depth;
            else if (w === 'u' && arg != null) {
              flush();
              out += String.fromCharCode(arg < 0 ? arg + 65536 : arg);
              alts = uc;
            } else if (w === 'par' || w === 'line' || w === 'row') { flush(); out += '\n'; }
            else if (w === 'tab' || w === 'cell') { flush(); out += '\t'; }
            else if (w === 'uc' && arg != null) uc = Math.max(0, Math.min(4, arg));
          }
          continue;
        }
        i += 2; continue;
      }

      if (ch === '\r' || ch === '\n') { i++; continue; }
      if (skipAt >= 0) { i++; continue; }
      if (alts > 0) { alts--; i++; continue; }     // 吃掉 \uN 的替身字符
      flush(); out += ch; i++;
    }

    flush();
    return clean(out);
  }

  /* ==================== HTML ==================== */
  function htmlText(raw) {
    var s = raw
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<\/(p|div|tr|h[1-6]|li|section|article)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/t[dh]>/gi, '\t')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(+n); });
    return clean(s);
  }

  /* ==================== 纯文本 ==================== */
  function plainText(d) {
    var s = decode(d, 'utf-8');
    if (s.indexOf('\uFFFD') >= 0) s = decode(d, 'gbk');
    return clean(s.replace(/^\uFEFF/, ''));
  }

  /* ==================== 容器类型嗅探 ==================== */
  // zip：看本地头里的明文文件名，判断是 docx 还是 xlsx
  function sniffZip(d) {
    var n = Math.min(d.length, 262144), CH = 8192, parts = [];
    for (var i = 0; i < n; i += CH) {
      parts.push(String.fromCharCode.apply(null, Array.prototype.slice.call(d.subarray(i, Math.min(n, i + CH)))));
    }
    var s = parts.join('');
    if (s.indexOf('word/document.xml') >= 0) return 'docx';
    if (s.indexOf('xl/workbook.xml') >= 0) return 'xlsx';
    return 'zip';
  }

  // OLE：看有没有 WordDocument / Workbook 流（.et 就是 OLE 包的 BIFF）
  function classifyOle(d) {
    try {
      var f = cfb(d);
      var names = f.entries.map(function (e) { return e.name; });
      if (names.indexOf('WordDocument') >= 0 || names.indexOf('WpsDocument') >= 0) return 'word';
      if (names.indexOf('Workbook') >= 0 || names.indexOf('Book') >= 0) return 'excel';
    } catch (e) { /* ignore */ }
    return 'ole';
  }

  /* ==================== 对外 ==================== */
  function isOle(d) { return d.length > 8 && d[0] === 0xD0 && d[1] === 0xCF && d[2] === 0x11 && d[3] === 0xE0; }
  function isZip(d) { return d.length > 4 && d[0] === 0x50 && d[1] === 0x4B && d[2] === 0x03 && d[3] === 0x04; }

  /**
   * @returns kind: 'zip' | 'excel' | 'text'；附 subtype / text
   *  kind==='docx' → 这其实是 docx 压缩包（新版 WPS 的 .wps 常这样），改后缀交给应用自己解
   */
  function extract(d) {
    if (isZip(d)) return { kind: 'zip', subtype: sniffZip(d) };

    if (isOle(d)) {
      if (classifyOle(d) === 'excel') return { kind: 'excel' };   // .et / 后缀写错的表格
      try {
        var t = wordText(d);
        if (t && t.replace(/\s/g, '').length >= 2) return { kind: 'text', text: t };
      } catch (e) { /* 落到抢救 */ }
      var s = salvage(d);
      if (s && s.replace(/\s/g, '').length >= 2) return { kind: 'text', text: s };
      throw new Error('文档里没读到文字');
    }

    var head = decode(d.subarray(0, 2048), 'utf-8');
    if (/^\s*{\\rtf/i.test(head)) return { kind: 'text', text: rtfText(decode(d, 'windows-1252')) };
    if (/<html|<body|<p[\s>]|<!doctype html/i.test(head)) return { kind: 'text', text: htmlText(plainText(d)) };

    var pt = plainText(d);
    if (pt.replace(/\s/g, '').length >= 2) return { kind: 'text', text: pt };
    throw new Error('文件格式无法识别');
  }

  var api = { extract: extract, sniffZip: sniffZip, classifyOle: classifyOle, wordText: wordText, salvage: salvage, rtfText: rtfText,
    htmlText: htmlText, plainText: plainText, isOle: isOle, isZip: isZip, _cfb: cfb };

  if (typeof module === 'object' && module.exports) module.exports = api;
  root.TQDocText = api;
})(typeof window !== 'undefined' ? window : globalThis);
