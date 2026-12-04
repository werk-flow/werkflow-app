import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hasBinary, imageMagick, runBinary } from '../../lib/document-structure/binaries';
import {
  FIXTURE_DOCUMENTS,
  MADE_UP_VALUES,
  fixturePdfPage,
  type FixtureDocument,
} from '@/lib/testing/fixtures/document-structure';
import { writePdf } from '../../lib/document-structure/pdf-writer';
import { filesUnder, runProbe } from '../../lib/document-structure/probe';
import { isAllowedWord } from '../../lib/document-structure/redact';

// The probe on real binaries: the synthetic documents as PDFs, as a scanned
// PDF and as two phone photos (one turned by its EXIF tag, one turned in its
// pixels), probed into a fresh temporary folder that is removed afterwards.

type SelfTestCheck = { name: string; ok: boolean };

export type SelfTestReport = { missing: string[]; checks: SelfTestCheck[] };

/** Binaries and Tesseract languages the probe needs and this machine lacks. */
function missingTools(): string[] {
  const missing: string[] = (['pdftotext', 'pdftoppm', 'tesseract'] as const).filter(
    (name) => !hasBinary(name),
  );
  if (!hasBinary('magick') && !hasBinary('convert')) missing.push('ImageMagick (magick or convert)');
  if (!hasBinary('tesseract')) return missing;
  const listed = runBinary('tesseract', ['--list-langs']);
  const languages = listed.ok
    ? listed.stdout
        .toString('utf8')
        .split('\n')
        .map((line) => line.trim())
    : [];
  for (const language of ['deu', 'osd'])
    if (!languages.includes(language)) missing.push(`Tesseract language ${language}`);
  return missing;
}

/** A JPEG with an EXIF APP1 segment that holds only the orientation tag. */
function withExifOrientation(jpeg: Buffer, orientation: number): Buffer {
  const tiff = Buffer.from([
    0x4d,
    0x4d,
    0,
    0x2a,
    0,
    0,
    0,
    8,
    0,
    1,
    0x01,
    0x12,
    0,
    3,
    0,
    0,
    0,
    1,
    0,
    orientation,
    0,
    0,
    0,
    0,
    0,
    0,
  ]);
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(payload.length + 2);
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1]), length, payload, jpeg.subarray(2)]);
}

function convertImage(input: Buffer, args: readonly string[]): Buffer {
  const result = runBinary(imageMagick(), ['png:-', ...args], input);
  if (!result.ok) throw new Error(`self-test: ImageMagick failed (exit ${result.exitCode ?? '?'})`);
  return result.stdout;
}

function fixtureNamed(name: string): FixtureDocument {
  const fixture = FIXTURE_DOCUMENTS.find((candidate) => candidate.name === name);
  if (fixture === undefined) throw new Error(`self-test: no fixture ${name}`);
  return fixture;
}

/** Writes the PDFs, the scan and the photos; returns the expected type per file name. */
function writeInputs(input: string): Map<string, string> {
  const expected = new Map<string, string>();
  for (const fixture of FIXTURE_DOCUMENTS) {
    writeFileSync(join(input, `${fixture.name}.pdf`), writePdf([fixturePdfPage(fixture)]));
    expected.set(`${fixture.name}.pdf`, fixture.type);
  }
  const raster = (name: string) => {
    const result = runBinary('pdftoppm', [
      '-r',
      '200',
      '-png',
      '-f',
      '1',
      '-l',
      '1',
      join(input, `${name}.pdf`),
    ]);
    if (!result.ok) throw new Error(`self-test: pdftoppm failed (exit ${result.exitCode ?? '?'})`);
    return result.stdout;
  };
  const noise = ['-attenuate', '0.4', '+noise', 'Gaussian'];
  const turned = convertImage(raster('angebot'), ['-rotate', '-90', ...noise, '-quality', '85', 'jpeg:-']);
  writeFileSync(join(input, 'foto-exif.jpg'), withExifOrientation(turned, 6));
  expected.set('foto-exif.jpg', 'angebot');
  writeFileSync(
    join(input, 'foto-gedreht.png'),
    convertImage(raster('regiebericht'), ['-rotate', '90', ...noise, 'png:-']),
  );
  expected.set('foto-gedreht.png', 'regiebericht');
  const page = raster('wartungsvertrag');
  const scan = {
    jpeg: convertImage(page, ['-colorspace', 'Gray', '-quality', '85', 'jpeg:-']),
    pixelWidth: page.readUInt32BE(16),
    pixelHeight: page.readUInt32BE(20),
  };
  writeFileSync(
    join(input, 'scan.pdf'),
    writePdf([{ ...fixturePdfPage(fixtureNamed('wartungsvertrag')), texts: [], scan }]),
  );
  expected.set('scan.pdf', 'wartungsvertrag');
  // A stamp in the text layer over a scanned body: the body must still be read.
  writeFileSync(
    join(input, 'scan-mit-stempel.pdf'),
    writePdf([
      {
        ...fixturePdfPage(fixtureNamed('wartungsvertrag')),
        texts: [{ x: 480, y: 820, size: 9, text: 'Seite 1 von 1' }],
        scan,
      },
    ]),
  );
  expected.set('scan-mit-stempel.pdf', 'wartungsvertrag');
  writeFileSync(join(input, 'notiz.heic'), '');
  return expected;
}

/** Words of a redacted text that are neither a placeholder nor on the allow-list: always none. */
function unlistedWords(text: string): string[] {
  const withoutMarks = text.replace(/^--- page \d+ ---$/gm, '').replace(/\[[^\]\n]*\]/g, ' ');
  return (withoutMarks.match(/[\p{L}\p{N}][\p{L}\p{N}.'-]*/gu) ?? []).filter((word) => !isAllowedWord(word));
}

/** Runs the probe on synthetic documents through the real binaries. */
export function runSelfTest(): SelfTestReport {
  const missing = missingTools();
  if (missing.length > 0) return { missing, checks: [] };
  const base = mkdtempSync(join(tmpdir(), 'structure-probe-self-test-'));
  try {
    const input = join(base, 'dokumente');
    const output = join(base, 'struktur');
    mkdirSync(input);
    const expected = writeInputs(input);
    const result = runProbe(input, output);
    const ids = new Map(
      readFileSync(result.indexPath, 'utf8')
        .trim()
        .split('\n')
        .map((line) => {
          const [id = '', name = ''] = line.split('\t');
          return [name, id] as const;
        }),
    );
    const outcome = (name: string) => result.outcomes.find((candidate) => candidate.id === ids.get(name));
    const structure = (name: string) => {
      const found = outcome(name);
      return found?.status === 'ok' ? found.structure : null;
    };
    const redactedFiles = filesUnder(output).filter((file) => file.endsWith('redacted.txt'));
    const outputText = filesUnder(output)
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n')
      .toLocaleLowerCase('de');
    const checks: SelfTestCheck[] = [
      {
        name: `all ${expected.size} documents read`,
        ok: result.outcomes.every((found) => found.status === 'ok'),
      },
      ...[...expected].map(([name, type]) => ({
        name: `${name}: type guess ${type}`,
        ok: structure(name)?.typeGuess.type === type,
      })),
      {
        name: 'no made-up value in any output file',
        ok: MADE_UP_VALUES.every((value) => !outputText.includes(value.toLocaleLowerCase('de'))),
      },
      {
        name: 'every word in redacted.txt outside a placeholder is on the allow-list',
        ok: redactedFiles.every((file) => unlistedWords(readFileSync(file, 'utf8')).length === 0),
      },
      {
        name: 'foto-exif.jpg: OCR confidence recorded',
        ok: (structure('foto-exif.jpg')?.ocr?.meanConfidence ?? null) !== null,
      },
      {
        name: 'foto-gedreht.png: rotation detected and its confidence recorded',
        ok:
          structure('foto-gedreht.png')?.ocr?.pages.every(
            (page) => page.rotation !== 0 && page.rotationConfidence !== null,
          ) === true,
      },
      ...['scan.pdf', 'scan-mit-stempel.pdf'].map((name) => ({
        name: `${name}: page read by OCR`,
        ok: (structure(name)?.ocr ?? null) !== null,
      })),
      { name: 'unsupported .heic counted, not read', ok: result.unsupported.get('.heic') === 1 },
      { name: 'name index outside the output folder', ok: !result.indexPath.startsWith(`${output}/`) },
    ];
    return { missing, checks };
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}
