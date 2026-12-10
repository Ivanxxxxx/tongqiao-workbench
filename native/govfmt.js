/* 统侨科工作台 · 公文固定版式引擎
 * 依据：主人喂入《公文写作格式规范》2026-07-14（最高优先级）+ GB/T 9704-2012
 * 职责：① 把公文纯文本解析成结构化段落；② 按规范生成 .docx；③ 页面内预览 A4 版式。
 * 依赖：window.docx（vendor/pdf/docx.umd.js，与格式转换工具共用，不额外增重）。
 */
(function () {
  'use strict';

  var CM = 567;            // 1 厘米 = 567 twips
  var LINE = 560;          // 固定行距 28 磅 = 560 twentieths
  var SZ2 = 44, SZ3 = 32, SZ4 = 28; // 二号/三号/四号（half-points）
  var F = {
    title: { ascii: 'Times New Roman', eastAsia: '方正小标宋简体' },
    h1: { ascii: 'Times New Roman', eastAsia: '黑体' },
    h2: { ascii: 'Times New Roman', eastAsia: '楷体_GB2312' },
    h3: { ascii: 'Times New Roman', eastAsia: '仿宋_GB2312' },
    body: { ascii: 'Times New Roman', eastAsia: '仿宋_GB2312' },
    sign: { ascii: 'Times New Roman', eastAsia: '仿宋_GB2312' },
    page: { ascii: 'Times New Roman', eastAsia: '宋体' }
  };
  var IND2 = 640;          // 首行缩进 2 字（三号 16pt × 2 = 32pt = 640 twips）
  var RIGHT4 = 1280;       // 落款右空 4 字（16pt × 4 = 64pt = 1280 twips）

  // 规范全文（注入 system prompt，保证每次生成结构一致）
  var SPEC = [
    '【固定排版格式 · 必须严格遵守】',
    '1. 第一行：文章大标题，单独一行，居中（如「关于开展XX工作的通知」），不加书名号外的任何装饰。',
    '2. 第二行：主送机关，顶格写，末尾用全角冒号（如「各部门：」）。无主送机关的文种（如讲话稿、工作总结、会议纪要）此行留空。',
    '3. 正文从第三行开始。层次序号固定为：一、→（一）→ 1. →（1），同级只用一种，不混用。',
    '4. 一级标题（一、二、）后不接正文另起行；正文每段开头空两字，段与段之间不空行。',
    '5. 数字和英文字母直接用阿拉伯数字与英文，不要写成中文大写（标题序号除外）。',
    '6. 附件：正文后空一行写「附件：1.XXXX」，附件与落款之间空三行。',
    '7. 落款：正文（或附件）后空三行，先写发文单位名称，下一行写日期，日期格式「2026年12月10日」。',
    '8. 结尾惯用语：通知「特此通知。」请示「妥否，请批复。」报告「以上报告，请审阅。」函「特此函复。」',
    '9. 只输出公文全文，不要 Markdown 符号、不要解释、不要用代码块包裹。',
    '10. 页面版式（页边距 上3.7/下3.5/左2.8/右2.6cm、字体字号、固定28磅行距、奇偶页页码）由系统按 GB/T 9704 统一套用，你只输出纯文字内容，不要写任何版式指令。'
  ].join('\n');

  // 常用落款单位识别（避免把单位名误判成正文）
  var SIGN_RE = /(局|部|科|处|厅|办|委|中心|政府|党工委|支部|团委|工会|协会|公司|学校|院|所|站|队|组|室|会)$/;

  function isDate(s) {
    return /^\d{4}年\d{1,2}月\d{1,2}日$/.test(s) || /^[XXXX]{4}年[X\d]{1,2}月[X\d]{1,2}日$/.test(s) || /^\d{4}\.\d{1,2}\.\d{1,2}$/.test(s);
  }
  function level(line) {
    if (/^[一二三四五六七八九十百]+、/.test(line)) return 'h1';
    if (/^（[一二三四五六七八九十百]+）/.test(line)) return 'h2';
    if (/^\d+[\.．]/.test(line) && !/^\d{4}年/.test(line)) return 'h3';
    if (/^（\d+）/.test(line)) return 'h4';
    if (/^附件[：:]/.test(line)) return 'attach';
    return 'body';
  }

  /** 把模型返回的纯文本按规范结构切成段落数组 */
  function parse(text) {
    var raw = String(text || '').replace(/\r/g, '');
    // 去掉模型偶尔套的 ```markdown 围栏
    raw = raw.replace(/^\s*```(?:[a-zA-Z]*)\s*\n?/, '').replace(/\n?```\s*$/, '');
    var lines = raw.split('\n').map(function (x) { return x.replace(/\s+$/, ''); });
    // 去首尾空行，中间空行压缩成最多 1 个（用于识别"空一行/空三行"）
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();

    var out = [];
    var i = 0;
    // 标题
    if (i < lines.length) {
      out.push({ kind: 'title', text: lines[i].trim() }); i++;
    }
    // 主送机关：第二行以冒号结尾且不是标题层级
    if (i < lines.length && /[：:]$/.test(lines[i].trim()) && !/^(一|二|三|四|五|六|七|八|九|十)、/.test(lines[i])) {
      out.push({ kind: 'recipient', text: lines[i].trim() }); i++;
    }
    // 正文 + 附件
    var rest = lines.slice(i);
    // 末尾两行：日期 + 落款（倒序找）
    var dateIdx = -1, signIdx = -1;
    for (var j = rest.length - 1; j >= 0; j--) {
      var t = rest[j].trim();
      if (!t) continue;
      if (dateIdx < 0 && isDate(t)) { dateIdx = j; continue; }
      if (dateIdx >= 0 && j === dateIdx - 1) {
        // 落款行：允许是"XX单位"或"XXX（盖章）"，且不在正文序号开头
        if (!/^[一二三四五六七八九十]+、/.test(t) && t.length <= 30) signIdx = j;
        break;
      }
    }
    var bodyEnd = rest.length;
    if (dateIdx >= 0 && signIdx >= 0) bodyEnd = signIdx;

    for (var k = 0; k < bodyEnd; k++) {
      var s = rest[k].trim();
      if (!s) { out.push({ kind: 'blank' }); continue; }
      out.push({ kind: level(s), text: s });
    }
    // 压缩连续空行到最多 2 个（落款前规范要空三行）
    var compact = [];
    out.forEach(function (p) {
      if (p.kind === 'blank') {
        var n = 0;
        while (compact.length && compact[compact.length - 1].kind === 'blank') { compact.pop(); n++; }
        for (var z = 0; z < Math.min(n + 1, 2); z++) compact.push({ kind: 'blank' });
      } else compact.push(p);
    });
    out = compact;
    if (signIdx >= 0) out.push({ kind: 'sign', text: rest[signIdx].trim() });
    if (dateIdx >= 0) out.push({ kind: 'date', text: rest[dateIdx].trim() });
    // 去掉尾部空行，落款前强制留 2 个空段（= 空三行视觉效果）
    while (out.length && out[out.length - 1].kind === 'blank') out.pop();
    if (signIdx >= 0) {
      var lastContent = -1;
      for (var m = out.length - 1; m >= 0; m--) if (out[m].kind !== 'sign' && out[m].kind !== 'date' && out[m].kind !== 'blank') { lastContent = m; break; }
      if (lastContent >= 0 && out[lastContent + 1] && out[lastContent + 1].kind === 'blank') {
        out.splice(lastContent + 1, 0, { kind: 'blank' });
      }
    }
    return out;
  }

  /** 生成符合规范的 docx Blob；依赖 window.docx */
  function buildDocx(parsed, meta) {
    if (!window.docx) throw new Error('Word 生成库未加载');
    var D = window.docx;
    meta = meta || {};
    function run(text, font, size, bold) {
      return new D.TextRun({ text: text, font: font, size: size || SZ3, bold: !!bold });
    }
    function mkPara(p) {
      var o = { spacing: { line: LINE, lineRule: D.LineRuleType.EXACT, before: 0, after: 0 } };
      switch (p.kind) {
        case 'title':
          o.alignment = D.AlignmentType.CENTER;
          o.children = [run(p.text, F.title, SZ2)];
          break;
        case 'recipient':
          o.alignment = D.AlignmentType.LEFT;
          o.children = [run(p.text, F.body, SZ3)];
          break;
        case 'h1':
          o.indent = { firstLine: IND2 };
          o.children = [run(p.text, F.h1, SZ3)];
          break;
        case 'h2':
          o.indent = { firstLine: IND2 };
          o.children = [run(p.text, F.h2, SZ3)];
          break;
        case 'h3':
          o.indent = { firstLine: IND2 };
          o.children = [run(p.text, F.h3, SZ3, true)];
          break;
        case 'h4':
          o.indent = { firstLine: IND2 };
          o.children = [run(p.text, F.h3, SZ3, true)];
          break;
        case 'attach':
          o.alignment = D.AlignmentType.LEFT;
          o.children = [run(p.text, F.body, SZ3)];
          break;
        case 'sign':
        case 'date':
          o.alignment = D.AlignmentType.RIGHT;
          o.indent = { right: RIGHT4 };
          o.children = [run(p.text, F.sign, SZ3)];
          break;
        case 'blank':
          o.children = [run('', F.body, SZ3)];
          break;
        default:
          o.alignment = D.AlignmentType.JUSTIFIED;
          o.indent = { firstLine: IND2 };
          o.children = [run(p.text, F.body, SZ3)];
      }
      return new D.Paragraph(o);
    }
    function footer(side) {
      return new D.Footer({ children: [new D.Paragraph({
        alignment: side === 'even' ? D.AlignmentType.LEFT : D.AlignmentType.RIGHT,
        indent: side === 'even' ? { left: 280 } : { right: 280 },
        children: [new D.TextRun({ children: ['— ', D.PageNumber.CURRENT, ' —'], font: F.page, size: SZ4 })]
      })] });
    }
    var doc = new D.Document({
      creator: '统侨科工作台', title: meta.title || '公文',
      features: { evenAndOddHeaders: true },
      sections: [{
        properties: {
          page: {
            margin: {
              top: Math.round(3.7 * CM), bottom: Math.round(3.5 * CM),
              left: Math.round(2.8 * CM), right: Math.round(2.6 * CM),
              footer: Math.round(2.8 * CM)
            }
          }
        },
        footers: { default: footer('odd'), even: footer('even') },
        children: parsed.map(mkPara)
      }]
    });
    return D.Packer.toBlob(doc);
  }

  /** 页面内 A4 版式预览（主题令牌化，模拟纸张） */
  function previewHtml(parsed) {
    return '<div class="gw-paper">' + parsed.map(function (p) {
      var cls = 'gw-p';
      if (p.kind === 'blank') return '<div class="gw-p gw-blank">&nbsp;</div>';
      if (p.kind === 'title') cls += ' gw-title';
      else if (p.kind === 'recipient') cls += ' gw-recipient';
      else if (p.kind === 'h1') cls += ' gw-h1';
      else if (p.kind === 'h2') cls += ' gw-h2';
      else if (p.kind === 'h3' || p.kind === 'h4') cls += ' gw-h3';
      else if (p.kind === 'attach') cls += ' gw-attach';
      else if (p.kind === 'sign' || p.kind === 'date') cls += ' gw-sign';
      return '<div class="' + cls + '">' + esc(p.text) + '</div>';
    }).join('') + '</div>';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  window.TQGovFmt = { SPEC: SPEC, parse: parse, buildDocx: buildDocx, previewHtml: previewHtml, CM: CM };
})();
