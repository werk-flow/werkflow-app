import { describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
