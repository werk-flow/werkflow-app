// A minimal PDF writer for synthetic documents: text in Helvetica, WinAnsi
// encoded, at given positions, over an optional JPEG filling the page as a
// scan. It renders the structure probe's self-test documents
// (lib/testing/fixtures/document-structure.ts) and the made-up replica
// documents (lib/testing/fixtures/document-replica/).

export type PdfText = { x: number; y: number; size: number; text: string };

type PdfScan = { jpeg: Buffer; pixelWidth: number; pixelHeight: number };

export type PdfPage = { width: number; height: number; texts: PdfText[]; scan?: PdfScan };

const WIN_ANSI_EXTRAS: Readonly<Record<string, number>> = {
  '€': 0x80,
  '„': 0x84,
  '–': 0x96,
  '“': 0x93,
  '”': 0x94,
};

/** The Windows-1252 bytes of `text`: Latin-1 and the extras above; any other character becomes `?`. */
export function winAnsiBytes(text: string): Buffer {
  return Buffer.from(
    [...text.normalize('NFC')].map((character) => {
      const code = WIN_ANSI_EXTRAS[character] ?? character.codePointAt(0) ?? 0x3f;
      return code <= 0xff ? code : 0x3f;
    }),
  );
}

function pdfString(text: string): string {
  let encoded = '';
  for (const byte of winAnsiBytes(text))
    encoded +=
      byte === 0x28 || byte === 0x29 || byte === 0x5c
        ? `\\${String.fromCharCode(byte)}`
        : String.fromCharCode(byte);
  return `(${encoded})`;
}

function contentStream(page: PdfPage): string {
  const scan = page.scan === undefined ? [] : [`q ${page.width} 0 0 ${page.height} 0 0 cm /Im1 Do Q`];
  const texts = page.texts.map(
    (item) => `BT /F1 ${item.size} Tf ${item.x} ${page.height - item.y} Td ${pdfString(item.text)} Tj ET`,
  );
  return [...scan, ...texts].join('\n');
}

/** The bytes of a PDF with one page per entry. */
export function writePdf(pages: readonly PdfPage[]): Buffer {
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, index) => `${4 + index * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  const scans: string[] = [];
  pages.forEach((page, index) => {
    const stream = contentStream(page);
    const image =
      page.scan === undefined ? '' : `/XObject << /Im1 ${4 + pages.length * 2 + scans.length} 0 R >> `;
    if (page.scan !== undefined)
      scans.push(
        `<< /Type /XObject /Subtype /Image /Width ${page.scan.pixelWidth} /Height ${page.scan.pixelHeight} ` +
          `/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.scan.jpeg.length} >>\n` +
          `stream\n${page.scan.jpeg.toString('latin1')}\nendstream`,
      );
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.width} ${page.height}] ` +
        `/Resources << /Font << /F1 3 0 R >> ${image}>> /Contents ${5 + index * 2} 0 R >>`,
      `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    );
  });
  objects.push(...scans);
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}
