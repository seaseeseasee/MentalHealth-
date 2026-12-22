// PDF report with embedded Thai fonts (Sarabun, SIL OFL; see fonts/README.md).
import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';

const REGULAR = fileURLToPath(new URL('../fonts/Sarabun-Regular.ttf', import.meta.url));
const BOLD = fileURLToPath(new URL('../fonts/Sarabun-Bold.ttf', import.meta.url));

export interface PdfMeta {
  title: string; from: string; to: string; generatedAt: string; assessment: string | null; note: string; min: number;
}
type Value = string | number | null;

const MARGIN = 36;

/** A4 landscape report: title, filters, summary, then the table with a repeated header row. */
export function buildPdf(meta: PdfMeta, summary: Record<string, Value>, head: string[], rows: Value[][]): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4', layout: 'landscape', margin: MARGIN, bufferPages: true,
    info: { Title: meta.title, Author: 'MindEase', Subject: 'รายงานข้อมูลรวม ไม่ระบุตัวบุคคล' }
  });
  doc.registerFont('th', REGULAR);
  doc.registerFont('thb', BOLD);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const width = doc.page.width - MARGIN * 2;
  const bottom = () => doc.page.height - MARGIN - 18;
  const text = (v: Value) => (v === null ? `<${meta.min}` : String(v));

  doc.font('thb').fontSize(20).fillColor('#1d3557').text(meta.title, MARGIN, MARGIN, { width });
  doc.font('th').fontSize(11).fillColor('#333333').moveDown(0.3);
  doc.text(`ช่วงเวลาที่วิเคราะห์: ${meta.from} ถึง ${meta.to}`, { width });
  if (meta.assessment) doc.text(`แบบประเมิน: ${meta.assessment}`, { width });
  doc.text(`วันที่จัดทำ: ${meta.generatedAt} (เวลาประเทศไทย)`, { width });
  doc.fillColor('#666666').fontSize(10).text(meta.note, { width });
  doc.moveDown(0.6);

  const entries = Object.entries(summary);
  if (entries.length) {
    doc.font('thb').fontSize(13).fillColor('#1d3557').text('สรุป', { width });
    doc.font('th').fontSize(11).fillColor('#222222');
    for (const [k, v] of entries) doc.text(`${k}: ${v === null ? `<${meta.min}` : v}`, { width });
    doc.moveDown(0.6);
  }

  // Columns share the width in proportion to their longest text, with a floor so numbers stay readable.
  const weights = head.map((h, c) => Math.max(8, Math.min(40, Math.max([...h].length, ...rows.map((r) => [...text(r[c] ?? null)].length)))));
  const total = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => (w / total) * width);
  const pad = 4;

  const rowHeight = (cells: string[], font: string) => {
    doc.font(font).fontSize(10);
    return Math.max(...cells.map((t, c) => doc.heightOfString(t, { width: widths[c] - pad * 2 }))) + pad * 2;
  };
  const drawRow = (cells: string[], y: number, h: number, isHead: boolean, shade: boolean) => {
    if (isHead) doc.rect(MARGIN, y, width, h).fill('#e8eef7');
    else if (shade) doc.rect(MARGIN, y, width, h).fill('#f6f8fb');
    doc.fillColor('#222222').font(isHead ? 'thb' : 'th').fontSize(10);
    let x = MARGIN;
    cells.forEach((t, c) => { doc.text(t, x + pad, y + pad, { width: widths[c] - pad * 2, lineBreak: true }); x += widths[c]; });
    doc.moveTo(MARGIN, y + h).lineTo(MARGIN + width, y + h).lineWidth(0.5).strokeColor('#cbd5e1').stroke();
  };

  const headCells = head.map(String);
  let y = doc.y;
  const drawHead = () => { const h = rowHeight(headCells, 'thb'); drawRow(headCells, y, h, true, false); y += h; };
  if (y + 40 > bottom()) { doc.addPage(); y = MARGIN; }
  drawHead();
  if (rows.length === 0) {
    doc.font('th').fontSize(11).fillColor('#666666').text('ไม่มีข้อมูลในช่วงเวลาที่เลือก', MARGIN + pad, y + 8, { width });
  }
  rows.forEach((row, i) => {
    const cells = head.map((_, c) => text(row[c] ?? null));
    const h = rowHeight(cells, 'th');
    if (y + h > bottom()) { doc.addPage(); y = MARGIN; drawHead(); }
    drawRow(cells, y, h, false, i % 2 === 1);
    y += h;
  });

  // Page numbers last, once the page count is known.
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    doc.font('th').fontSize(9).fillColor('#888888');
    // Writing inside the bottom margin would add a page, so the margin is lowered for the footer line only.
    const m = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.text(`MindEase · หน้า ${i + 1}/${range.count}`, MARGIN, doc.page.height - MARGIN, { width, align: 'right', lineBreak: false });
    doc.page.margins.bottom = m;
  }
  doc.end();
  return done;
}
