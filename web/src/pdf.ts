/**
 * Minimal dependency-free PDF writer.
 *
 * A receipt is a single page of text, so pulling in a PDF library (jsPDF is
 * ~350KB) for that is not worth the bundle. This writes a valid PDF 1.4 by
 * hand: one page, Helvetica, text lines at fixed positions.
 *
 * Scope is deliberately narrow — text only, one page, no images. If a receipt
 * ever needs a logo or a second page, use a real library instead of extending
 * this.
 */

/** Escape a string for a PDF literal ( ) \ are the only special chars. */
function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/** Strip anything outside WinAnsi-ish printable ASCII so offsets stay byte-exact. */
function ascii(s: string): string {
  return s.replace(/[^\x20-\x7E]/g, '?');
}

export type PdfLine = {
  text: string;
  /** Font size in points. */
  size?: number;
  /** Extra gap above this line, in points. */
  gap?: number;
  bold?: boolean;
};

/**
 * Build a one-page PDF from lines. Returns a Blob.
 *
 * Page is A4 at 72dpi (595 x 842 pt) with a 56pt margin, which prints cleanly
 * and matches the on-screen receipt proportions.
 */
export function buildReceiptPdf(lines: PdfLine[]): Blob {
  const W = 595, H = 842, M = 56;
  const parts: string[] = [];
  let y = H - M;

  for (const l of lines) {
    y -= (l.gap ?? 0);
    const size = l.size ?? 11;
    const font = l.bold ? '/F2' : '/F1';
    parts.push(`BT ${font} ${size} Tf 1 0 0 1 ${M} ${y.toFixed(2)} Tm (${esc(ascii(l.text))}) Tj ET`);
    y -= size * 1.45;
  }

  const content = parts.join('\n');
  const objs: string[] = [];
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objs.push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] ` +
    '/Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>',
  );
  objs.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objs.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;

  return new Blob([pdf], { type: 'application/pdf' });
}

/** Trigger a browser download of a Blob. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke on the next tick so the download has started.
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}