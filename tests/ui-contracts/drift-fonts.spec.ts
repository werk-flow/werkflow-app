import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { APP_FONTS, fontFindings } from '../../lib/testing/drift/fonts';
import { SCOPE_ROOT, inScope } from '../../lib/testing/drift/patterns';

// Planted-defect proofs of the font check (lib/testing/drift/fonts.ts, #848 "No drift"): a page set in the
// app's own font files passes, also with a text font button inside a heading and with form fields, and each
// planted fault fails: a family of its own, a weight the file does not hold, a file that never arrives, a
// character the file lacks, a field's value or placeholder (a password's too) and a lone dash in a family of
// its own.

const ORIGIN = 'http://localhost/drift-fonts';
const FAMILIES = ['textFont', 'headingFont', 'figureFont'] as const;
const FILES = { textFont: 'text.woff2', headingFont: 'heading.woff2', figureFont: 'heading.woff2' } as const;

type Fault =
  | 'foreign-family'
  | 'weight'
  | 'missing-file'
  | 'missing-glyph'
  | 'field-value'
  | 'field-placeholder'
  | 'password-placeholder'
  | 'dash';

/** The faces as app/layout.tsx wires them, waiting for their files so the proof does not race them. */
function faces(fault: Fault | undefined): string {
  return FAMILIES.map((family) => {
    const [lightest, heaviest] = APP_FONTS[family].weights;
    const file = fault === 'missing-file' && family === 'textFont' ? 'missing.woff2' : FILES[family];
    return `@font-face { font-family: '${family}'; font-weight: ${lightest} ${heaviest}; font-display: block; src: url(/drift-fonts/${file}) format('woff2'); }`;
  }).join('\n');
}

function body(fault: Fault | undefined): string {
  return `<main>
    <h1 style="font-family: headingFont; font-weight: ${fault === 'weight' ? 700 : 600}">Zeiterfassung</h1>
    <p style="font-family: ${fault === 'foreign-family' ? 'monospace' : 'textFont'}">Heizkreis spülen und die Übergabe vorbereiten.</p>
    <span style="font-family: figureFont; font-weight: 600">07:30–16:00</span>
    <p style="font-family: textFont">Kalender${fault === 'missing-glyph' ? ' 漢' : ''}</p>
    <h2 style="font-family: headingFont; font-weight: 600">Aufträge <button style="font-family: textFont; font-weight: 400">Bearbeiten</button></h2>
    <input value="Heizkreis" style="font-family: ${fault === 'field-value' ? 'monospace' : 'textFont'}">
    <textarea placeholder="Nachricht schreiben" style="font-family: textFont"></textarea>
    <input type="password" placeholder="Neues Passwort" style="font-family: ${fault === 'password-placeholder' ? 'monospace' : 'textFont'}">
    <span style="font-family: ${fault === 'dash' ? 'monospace' : 'textFont'}">—</span>
  </main>`;
}

/** The placeholder's own style, which a field draws apart from its value. */
function placeholder(fault: Fault | undefined): string {
  return fault === 'field-placeholder' ? 'textarea::placeholder { font-family: monospace; }' : '';
}

async function show(page: Page, fault?: Fault): Promise<void> {
  assertWorkspaceTestLock();
  await page.route(`${ORIGIN}**`, (route) => {
    const file = new URL(route.request().url()).pathname.split('/').at(-1) ?? '';
    if (file === 'text.woff2' || file === 'heading.woff2')
      return route.fulfill({ path: resolve(__dirname, '../../fonts', file), contentType: 'font/woff2' });
    if (file.endsWith('.woff2')) return route.fulfill({ status: 404 });
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="de"><head><meta charset="utf-8"><style>${faces(fault)}${placeholder(fault)}</style></head><body>${body(fault)}</body></html>`,
    });
  });
  await page.goto(ORIGIN);
  await page.evaluate(async () => {
    document.body.getBoundingClientRect();
    await document.fonts.ready;
  });
}

async function findings(page: Page): Promise<string[]> {
  return inScope(page, 'main', async () =>
    (await fontFindings(page, SCOPE_ROOT)).findings.map(({ found }) => found),
  );
}

test('a page drawn in the app’s own font files passes, and its evidence names them', async ({ page }) => {
  await show(page);
  const { findings: found, evidence } = await inScope(page, 'main', () => fontFindings(page, SCOPE_ROOT));
  expect(found).toEqual([]);
  expect(evidence.texts).toBe(10);
  expect(evidence.drawn).toEqual({
    textFont: ['WerkFlow Text'],
    headingFont: ['WerkFlow Heading'],
    figureFont: ['WerkFlow Heading'],
  });
  expect(Object.values(evidence.loaded).every(Boolean)).toBe(true);
});

const FAULTS: readonly { fault: Fault; problem: string | RegExp }[] = [
  {
    fault: 'foreign-family',
    problem: 'a p in the scope is set in monospace, not in textFont, headingFont, figureFont',
  },
  {
    fault: 'weight',
    problem: 'a h1 in the scope asks headingFont for weight 700, which its file does not hold',
  },
  {
    fault: 'missing-file',
    problem: /^a p in the scope in textFont is drawn with (?!WerkFlow Text).+, not with WerkFlow Text alone$/,
  },
  {
    fault: 'field-value',
    problem: 'a input in the scope is set in monospace, not in textFont, headingFont, figureFont',
  },
  {
    fault: 'field-placeholder',
    problem:
      'a textarea placeholder in the scope is set in monospace, not in textFont, headingFont, figureFont',
  },
  {
    fault: 'password-placeholder',
    problem: 'a input placeholder in the scope is set in monospace, not in textFont, headingFont, figureFont',
  },
  {
    fault: 'dash',
    problem: 'a span in the scope is set in monospace, not in textFont, headingFont, figureFont',
  },
  {
    fault: 'missing-glyph',
    // The file draws the word, a stand-in draws the glyph it lacks; the fonts are named in sorted order.
    problem:
      /^a p in the scope in textFont is drawn with (?=.*, )(?:.+, )?WerkFlow Text(?:, .+)?, not with WerkFlow Text alone$/,
  },
];

for (const { fault, problem } of FAULTS)
  test(`the font check refuses ${fault}`, async ({ page }) => {
    await show(page, fault);
    const found = await findings(page);
    expect(
      found.some((entry) => (typeof problem === 'string' ? entry === problem : problem.test(entry))),
      found.join('\n'),
    ).toBe(true);
  });
