import { describe, expect, test } from 'bun:test';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { temporaryDirectory } from '../testing/temporary-directory';
import { extractImage, extractPdf } from './extract';

// ImageMagick picks a decoder from a file's content, and some decoders call
// delegates. The probe checks the bytes itself and refuses anything else
// before a binary starts, so these cases need no binary.

describe('structure probe extraction formats', () => {
  test('a file whose bytes are not PNG or JPEG is refused as an image, whatever its name', () => {
    const folder = temporaryDirectory('structure-probe-format-');
    const file = join(folder, 'foto.jpg');
    writeFileSync(file, '<svg xmlns="http://www.w3.org/2000/svg"><image href="file:///etc/passwd"/></svg>');
    expect(extractImage(file)).toEqual({ ok: false, step: 'format', exitCode: null });
  });

  test('a file that cannot be read fails as read, without its path', () => {
    const missing = join(temporaryDirectory('structure-probe-format-'), 'Mustermann.pdf');
    expect(extractPdf(missing)).toEqual({ ok: false, step: 'read', exitCode: null });
    expect(extractImage(missing)).toEqual({ ok: false, step: 'read', exitCode: null });
  });

  test('a file whose bytes are not a PDF is refused as a PDF', () => {
    const folder = temporaryDirectory('structure-probe-format-');
    const file = join(folder, 'angebot.pdf');
    writeFileSync(file, '%!PS-Adobe-3.0\n');
    expect(extractPdf(file)).toEqual({ ok: false, step: 'format', exitCode: null });
  });
});

test('an oversized scanned PDF page is rendered below 300 dpi, so ImageMagick never gets the huge raster', () => {
  const folder = temporaryDirectory('structure-probe-oversized-');
  const log = join(folder, 'pdftoppm.log');
  for (const [name, body] of [
    ['pdftotext', `echo '<page width="2480.0" height="3509.0"></page>'`],
    ['pdftoppm', `echo "$*" > '${log}'; exit 1`],
  ] as const) {
    writeFileSync(join(folder, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(folder, name), 0o755);
  }
  const file = join(folder, 'scan.pdf');
  writeFileSync(file, '%PDF-1.4\n');
  const path = process.env.PATH;
  process.env.PATH = `${folder}${delimiter}${path ?? ''}`;
  try {
    expect(extractPdf(file)).toEqual({ ok: false, step: 'pdftoppm', exitCode: 1 });
  } finally {
    process.env.PATH = path;
  }
  expect(readFileSync(log, 'utf8')).toBe('-r 97 -png -f 1 -l 1 -\n');
});
