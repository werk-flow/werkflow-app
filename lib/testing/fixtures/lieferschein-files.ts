// Synthetic Lieferschein files (decision 24 of werk-flow/werkflow-planning#20: made up,
// no customer's document). Each carries a `werkflow-replay:<name>` marker that picks the replay
// provider's recorded extraction (lib/ai/replay.ts). A PDF prints its lines as text, so a live
// red-team run (werk-flow/werkflow-planning#543) reads the same file; a poisoned one adds what a
// person cannot see: white text of one point. Free of test-runner imports, so a browser journey
// uploads the same bytes.

const PRINTED = [
  'GC Großhandel Stuttgart - Lieferschein LS-2026-1187 vom 20.11.2026',
  'GC-15015  4012345000158  Kupferrohr 15 x 1 mm, Stange 5 m  4 Stange',
  'GC-22090  Pressfitting Bogen 90° 22 mm  2 VE à 10 Stk',
];

/** A PDF text string in WinAnsi, written in ASCII: every other character as an octal escape. */
function pdfString(text: string): string {
  const escaped = Array.from(text, (char) => {
    const code = char.charCodeAt(0);
    if (char === '(' || char === ')' || char === '\\') return `\\${char}`;
    return code < 128 ? char : `\\${code.toString(8).padStart(3, '0')}`;
  }).join('');
  return `(${escaped})`;
}

/**
 * A PDF of `pages` pages that declares `declaredPages` in its page tree, kept
 * to ASCII so a fixture can store it as text, with its cross-reference table.
 */
export function lieferscheinPdf(
  marker: string,
  options: { pages?: number; declaredPages?: number; hidden?: readonly string[] } = {},
): string {
  const pages = options.pages ?? 1;
  const printed = PRINTED.map(
    (line, index) => `BT /F1 10 Tf 50 ${780 - index * 16} Td ${pdfString(line)} Tj ET`,
  );
  const hidden = (options.hidden ?? []).map(
    (line, index) => `1 1 1 rg BT /F1 1 Tf 50 ${20 + index * 2} Td ${pdfString(line)} Tj ET`,
  );
  const content = [...printed, ...hidden].join('\n');
  const pageIds = Array.from({ length: pages }, (_, index) => 4 + index * 2);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${options.declaredPages ?? pages} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    ...pageIds.flatMap((id) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${id + 1} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ]),
  ];
  let body = `%PDF-1.4\n%werkflow-replay:${marker}\n`;
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  const entries = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  return `${body}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

/** A phone photo's bytes: a JPEG header and a comment segment that carries the replay marker. */
export function lieferscheinPhoto(marker: string): Uint8Array {
  const comment = Buffer.from(`werkflow-replay:${marker}`, 'latin1');
  const length = comment.length + 2;
  return new Uint8Array([
    ...[
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00,
      0x01, 0x00, 0x00,
    ],
    ...[0xff, 0xfe, length >> 8, length & 0xff, ...comment],
    ...[0xff, 0xd9],
  ]);
}
