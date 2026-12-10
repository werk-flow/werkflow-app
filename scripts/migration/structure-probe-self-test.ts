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
// PDF and as photos (one turned by its EXIF tag, six turned 90°, 180° or
// 270° in their pixels with and without a tag, one word on its side, one dim),
// probed into a fresh temporary folder that is removed afterwards.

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

// A phone shot of a page: the ink greyed and the paper dimmed, light falling
// off across the page, blur, sensor noise and a dark desk around it. A fixed
// seed keeps the noise the same on every run.
const phoneShot = (page: Buffer, dim: boolean) => {
  const [ink, paper, blur, noise] = dim
    ? ['45%,70%', 'gray(90%)-gray(45%)', '0x2', '0.8']
    : ['35%,80%', 'gray(100%)-gray(70%)', '0x1.5', '0.6'];
  const size = `${page.readUInt32BE(20)}x${page.readUInt32BE(16)}`;
  return convertImage(
    page,
    `-seed 7 +level ${ink} ( -size ${size} gradient:${paper} -rotate 90 ) -compose Multiply -composite -compose Over -modulate 100,0 -blur ${blur} -attenuate ${noise} +noise Gaussian -bordercolor gray(20%) -border 200 png:-`.split(
      ' ',
    ),
  );
};

/** Writes the PDFs, the scan and the photos; returns the expected type per file name and the rotation that turns each photo upright. */
function writeInputs(input: string): { expected: Map<string, string>; rotations: Map<string, number> } {
  const expected = new Map<string, string>();
  const rotations = new Map<string, number>();
  for (const fixture of FIXTURE_DOCUMENTS) {
    writeFileSync(join(input, `${fixture.name}.pdf`), writePdf([fixturePdfPage(fixture)]));
    expected.set(`${fixture.name}.pdf`, fixture.type);
  }
  const raster = (name: string, dpi: number) => {
    const result = runBinary('pdftoppm', [
      '-r',
      String(dpi),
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
  const turned = convertImage(raster('angebot', 200), [
    '-rotate',
    '-90',
    ...noise,
    '-quality',
    '85',
    'jpeg:-',
  ]);
  writeFileSync(join(input, 'foto-exif.jpg'), withExifOrientation(turned, 6));
  expected.set('foto-exif.jpg', 'angebot');
  rotations.set('foto-exif.jpg', 0);
  // Turned in its pixels, as a phone held sideways over a page on the desk
  // takes it: once without EXIF, once with a tag that says „upright“.
  const shot = phoneShot(raster('ausschreibung', 300), false);
  for (const turn of [90, 180, 270]) {
    const jpeg = convertImage(shot, ['-rotate', String(turn), '-quality', '80', 'jpeg:-']);
    for (const [name, bytes] of [
      [`foto-${turn}.jpg`, jpeg],
      [`foto-${turn}-exif-1.jpg`, withExifOrientation(jpeg, 1)],
    ] as const) {
      writeFileSync(join(input, name), bytes);
      expected.set(name, 'ausschreibung');
      rotations.set(name, 360 - turn);
    }
  }
  // One word on its side: too little for OSD, and the plain reading lies
  // sideways, so only the trial turns it upright.
  writeFileSync(
    join(input, 'foto-ein-wort.png'),
    convertImage(
      raster('angebot', 200),
      '-crop 500x120+100+400 +repage -bordercolor gray(100%) -border 80 -rotate 90 png:-'.split(' '),
    ),
  );
  expected.set('foto-ein-wort.png', 'angebot');
  rotations.set('foto-ein-wort.png', 270);
  // Dim and low in contrast: OSD and a plain reading find nothing.
  writeFileSync(
    join(input, 'foto-dunkel.jpg'),
    convertImage(phoneShot(raster('ausschreibung', 300), true), [
      '-rotate',
      '90',
      '-quality',
      '75',
      'jpeg:-',
    ]),
  );
  expected.set('foto-dunkel.jpg', 'ausschreibung');
  rotations.set('foto-dunkel.jpg', 270);
  const page = raster('wartungsvertrag', 200);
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
  return { expected, rotations };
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
    const { expected, rotations } = writeInputs(input);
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
      ...[...rotations].map(([name, rotation]) => ({
        name: `${name}: turned ${rotation}° upright, its confidence recorded`,
        ok:
          structure(name)?.ocr?.pages.every(
            (page) => page.rotation === rotation && page.meanConfidence !== null,
          ) === true,
      })),
      {
        name: 'foto-dunkel.jpg: read with the contrast raised',
        ok: structure('foto-dunkel.jpg')?.ocr?.pages.every((page) => page.contrast === 'raised') === true,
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
