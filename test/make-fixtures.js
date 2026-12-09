const D = require('docx'); const fs = require('fs'); const path = require('path');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const out = path.join(__dirname, 'fixtures');
const zlib = require('zlib');
function png(w, h, rgb) { // tiny solid PNG
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
(async () => {
  const img = png(120, 60, [61, 123, 232]);
  fs.writeFileSync(path.join(out, 'sample.png'), img);
  const doc = new D.Document({
    styles: { default: { document: { run: { font: 'Palatino', size: 24 } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1440, right: 1440 } } },
      headers: { default: new D.Header({ children: [new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.TextRun('Quarterly Report Header')] })] }) },
      footers: { default: new D.Footer({ children: [new D.Paragraph({ alignment: D.AlignmentType.RIGHT, children: [new D.TextRun({ children: [D.PageNumber.CURRENT] })] })] }) },
      children: [
        new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, children: [new D.TextRun('Imported Heading One')] }),
        new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.TextRun('This paragraph is centred.')] }),
        new D.Paragraph({ children: [new D.TextRun({ text: 'Bold words', bold: true }), new D.TextRun(' and '), new D.TextRun({ text: 'italic Georgia 16pt', italics: true, font: 'Georgia', size: 32 })] }),
        new D.Paragraph({ indent: { firstLine: 720 }, children: [new D.TextRun('First-line indented paragraph with enough text to wrap onto a second line in the editor so it can be checked.')] }),
        new D.Paragraph({ heading: D.HeadingLevel.HEADING_2, children: [new D.TextRun('A table')] }),
        new D.Table({ rows: [['Name', 'Qty'], ['Apples', '3'], ['Pears', '5']].map((r, i) => new D.TableRow({ children: r.map(c => new D.TableCell({ children: [new D.Paragraph({ children: [new D.TextRun({ text: c, bold: i === 0 })] })] })) })) }),
        new D.Paragraph({ children: [new D.ImageRun({ type: 'png', data: img, transformation: { width: 120, height: 60 } })] }),
        new D.Paragraph({ children: [new D.PageBreak()] }),
        new D.Paragraph({ heading: D.HeadingLevel.HEADING_2, children: [new D.TextRun('Second page')] }),
        new D.Paragraph({ numbering: undefined, children: [new D.TextRun('Text after the page break.')] }),
      ],
    }],
  });
  fs.writeFileSync(path.join(out, 'report.docx'), await D.Packer.toBuffer(doc));
  fs.writeFileSync(path.join(out, 'letter.rtf'), String.raw`{\rtf1\ansi\ansicpg1252\deff0{\fonttbl{\f0\froman Times New Roman;}{\f1\fswiss Helvetica;}}{\colortbl;\red200\green0\blue0;}
\paperw12240\paperh15840\margl1440\margr1440\margt1440\margb1440
\pard\qc\outlinelevel0\b\fs36 RTF Title\b0\fs24\par
\pard\ql Dear reader, this is {\i italic}, {\b bold} and {\cf1 red} text with caf\'e9 and 舒? a dash.\par
\pard{\listtext 舦?\tab}\ls1 First bullet\par
\pard{\listtext 舦?\tab}\ls1 Second bullet\par
\trowd\cellx3000\cellx6000\pard\intbl A1\cell B1\cell\row
\trowd\cellx3000\cellx6000\pard\intbl A2\cell B2\cell\row
\pard Closing line.\par}`.replace(/\u8212/g, '\\u8212').replace(/\u8226/g, '\\u8226'));
  fs.writeFileSync(path.join(out, 'notes.txt'), 'First paragraph of plain text.\nStill first paragraph.\n\nSecond paragraph here.\n');
  fs.writeFileSync(path.join(out, 'readme.md'), '# Markdown Title\n\nSome **bold** and *italic*.\n\n- one\n- two\n\n> quoted\n');
  const pdf = await PDFDocument.create();
  const f = await pdf.embedFont(StandardFonts.Helvetica), fb = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (let p = 0; p < 2; p++) {
    const page = pdf.addPage([612, 792]);
    page.drawText(p ? 'Chapter Two' : 'PDF Heading', { x: 72, y: 700, size: 24, font: fb });
    const lines = ['This is the first line of a paragraph inside', 'a generated PDF used for testing conversion.', '', 'Another paragraph starts here after a gap.'];
    lines.forEach((l, i) => l && page.drawText(l, { x: 72, y: 660 - i * 16, size: 12, font: f }));
  }
  fs.writeFileSync(path.join(out, 'brochure.pdf'), await pdf.save());
  console.log(fs.readdirSync(out).join(' '));
})();
