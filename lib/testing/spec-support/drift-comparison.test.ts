// Rule test: the comparison of one screen with its design (`bun run compare:screen`) passes only a screen that
// was captured and measured in every view, and names each planted difference and each missing view.
import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importLoadingSaxon } from '../../invoicing/fixtures/saxon-import';
import {
  captureRun,
  comparedWidths,
  designOf,
  failuresOf,
  recordedViews,
  runProblems,
} from '../drift/compare-run';
import { contactSheet } from '../drift/contact-sheet';
import { designAddress, measureDesign, pageProblem } from '../drift/design-pages';
import type { PartSize } from '../drift/grundlagen';
import { screenComparisonCommand } from '../runner/screen-comparison-run';
import { temporaryDirectory } from '../temporary-directory';
import {
  compareScreen,
  comparisonReport,
  matches,
  type ComparedCapture,
  type DesignView,
  type ScreenView,
  type View,
} from '../drift/screen-comparison';

const { COMPANY_SCREENS } = await importLoadingSaxon(
  () => import('../../../tests/audit/support/company/screens'),
);
const { capturesOf, companyExamples, screenGrep } = await importLoadingSaxon(
  () => import('../../../tests/audit/support/company/examples'),
);

const VIEWS: readonly View[] = [1280, 375].flatMap((width) => [
  { width, scheme: 'light' as const },
  { width, scheme: 'dark' as const },
]);
const button = (size: string): PartSize => ({ part: 'button', size, where: 'button „Anlegen“' });
const badge: PartSize = { part: 'badge', size: '22 px high', where: 'span „Offen“' };
const PARTS = [button('36 px high'), badge];

const shown = (view: View, change: Partial<ScreenView> = {}): ScreenView => ({
  ...view,
  image: 'screen.png',
  pattern: 'list-page',
  roots: ['list-page'],
  findings: [],
  parts: PARTS,
  ...change,
});
const drawn = (view: View, parts: readonly PartSize[] = PARTS): DesignView => ({
  ...view,
  image: 'design.png',
  parts,
});

const capture = (change: Partial<ComparedCapture> = {}): ComparedCapture => ({
  capture: 'admin-kunden',
  views: VIEWS,
  screen: VIEWS.map((view) => shown(view)),
  design: VIEWS.map((view) => drawn(view)),
  designNamesParts: true,
  failures: [],
  ...change,
});

test('a screen that shows its design in every view matches', () => {
  const comparison = compareScreen([capture()]);
  expect(comparison).toEqual({ compared: 4, needed: 4, differences: [], missing: [], unjudged: [] });
  expect(matches(comparison)).toBe(true);
  expect(comparisonReport('admin-kunden', comparison)).toContain('# admin-kunden: MATCHES');
});

test('a wrong element is one difference that names every view with it', () => {
  const screen = VIEWS.map((view) =>
    shown(view, view.width === 375 ? { parts: [button('30 px high'), badge] } : {}),
  );
  const comparison = compareScreen([capture({ screen })]);
  expect(comparison.differences).toEqual([
    {
      captures: ['admin-kunden'],
      part: 'button',
      design: '36 px high',
      screen: '30 px high',
      where: 'button „Anlegen“',
      views: VIEWS.filter(({ width }) => width === 375),
    },
  ]);
  expect(matches(comparison)).toBe(false);
  expect(comparisonReport('admin-kunden', comparison)).toContain(
    '| 1 | admin-kunden | button | 36 px high | 30 px high | button „Anlegen“ | 375 |',
  );
});

test('the same difference in two captures is one row, in other views another', () => {
  const small = (width: number): ScreenView[] =>
    VIEWS.map((view) => shown(view, view.width >= width ? { parts: [button('30 px high'), badge] } : {}));
  const office = (screen: ScreenView[]): ComparedCapture => capture({ capture: 'buero-kunden', screen });
  const same = compareScreen([capture({ screen: small(375) }), office(small(375))]);
  expect(same.differences.map(({ captures }) => captures)).toEqual([['admin-kunden', 'buero-kunden']]);
  const apart = compareScreen([capture({ screen: small(375) }), office(small(1280))]);
  expect(apart.differences.map(({ captures, views }) => [captures, views.length])).toEqual([
    [['admin-kunden'], 4],
    [['buero-kunden'], 2],
  ]);
});

test('a missing element is a difference, and stands for the eye where the design names no parts', () => {
  const screen = VIEWS.map((view) => shown(view, { parts: [badge] }));
  const bare = compareScreen([capture({ screen })]);
  expect(bare.differences.map(({ part, screen: found }) => [part, found])).toEqual([['button', 'none']]);
  expect(matches(bare)).toBe(false);
  const arranged = compareScreen([capture({ screen, designNamesParts: false })]);
  expect(arranged.differences).toEqual([]);
  expect(arranged.unjudged.map(({ part, screen: found }) => [part, found])).toEqual([['button', 'none']]);
});

test('a drift finding and a wrong page part are differences', () => {
  const screen = VIEWS.map((view) =>
    shown(view, {
      roots: [],
      findings: [{ rule: 'layout', found: 'region filter is missing', where: 'main' }],
    }),
  );
  const { differences } = compareScreen([capture({ screen })]);
  expect(differences.map(({ part, screen: found }) => [part, found])).toEqual([
    ['page part', 'none'],
    ['layout', 'region filter is missing'],
  ]);
});

test('a view that was not captured is missing, and the rest never passes for it', () => {
  const comparison = compareScreen([capture({ screen: VIEWS.slice(0, 3).map((view) => shown(view)) })]);
  expect(comparison.compared).toBe(3);
  expect(comparison.missing).toEqual([
    { captures: ['admin-kunden'], what: 'the screen was not captured', views: VIEWS.slice(3) },
  ]);
  expect(matches(comparison)).toBe(false);
  const report = comparisonReport('admin-kunden', comparison);
  expect(report).toContain('# admin-kunden: INCOMPLETE');
  expect(report).toContain('| admin-kunden | the screen was not captured | 375 dark |');
});

test('an absent design and a failed test are missing, never a pass', () => {
  const design = VIEWS.map((view) => ({ ...view, problem: 'the design page kunden-375.html is absent' }));
  const absent = compareScreen([capture({ design })]);
  expect(absent.compared).toBe(0);
  expect(absent.missing.map(({ what, views }) => [what, views.length])).toEqual([
    ['the design page kunden-375.html is absent', 4],
  ]);
  expect(matches(absent)).toBe(false);
  expect(matches(compareScreen([capture({ design: [] })]))).toBe(false);
  expect(matches(compareScreen([capture({ failures: ['its test failed: no data'] })]))).toBe(false);
  expect(matches(compareScreen([]))).toBe(false);
});

test('each screen’s run takes exactly its own captures', () => {
  const examples = companyExamples(COMPANY_SCREENS);
  const titles = examples.map(({ screen }) => `@ACCEPT shk-betrieb ${screen.id}`);
  for (const screenId of new Set(examples.map((example) => example.screenId))) {
    const own = examples.filter((example) => example.screenId === screenId).map(({ screen }) => screen.id);
    expect(capturesOf(screenId).map(({ id }) => id)).toEqual(own);
    expect(titles.filter((title) => new RegExp(screenGrep(screenId)).test(title))).toEqual(
      own.map((id) => `@ACCEPT shk-betrieb ${id}`),
    );
  }
});

test('a view without one part on both sides is missing, while single unmatched parts stay for the eye', () => {
  const what = 'screen and design share no part to compare';
  for (const parts of [[], [badge]]) {
    const screen = VIEWS.map((view, index) => shown(view, index === 0 ? { parts } : {}));
    const design = VIEWS.map((view, index) => drawn(view, index === 0 ? [button('36 px high')] : PARTS));
    const comparison = compareScreen([capture({ screen, design, designNamesParts: false })]);
    expect(comparison.compared).toBe(3);
    expect(comparison.missing).toEqual([{ captures: ['admin-kunden'], what, views: VIEWS.slice(0, 1) }]);
    expect(matches(comparison)).toBe(false);
  }
  const screen = VIEWS.map((view) => shown(view, { parts: [badge] }));
  const partly = compareScreen([capture({ screen, designNamesParts: false })]);
  expect(partly.unjudged.map(({ part }) => part)).toEqual(['button']);
  expect(matches(partly)).toBe(true);
});

test('a capture in another state asks the design for that state, apart from how the state is held', () => {
  const states = COMPANY_SCREENS.flatMap(({ id, designState }) => (designState ? [[id, designState]] : []));
  expect(Object.fromEntries(states)).toEqual({
    'admin-buchhaltung-monat': 'laedt',
    'buero-buchhaltung-monat': 'laedt',
    'admin-ki-start-laedt': 'laedt',
    'buero-ki-start-laedt': 'laedt',
    'employee-ki-start-laedt': 'laedt',
    'employee-ki-start-leer': 'leer',
    'employee-ki-chat-laedt': 'laedt',
    'admin-ki-fehler': 'fehler',
  });
  // A held loading view and a running answer are never compared with the finished page.
  const loading = COMPANY_SCREENS.filter(({ state, running }) => state ?? running);
  expect(loading.map(({ designState }) => designState)).toEqual(loading.map(() => 'laedt'));

  const view = { width: 375, scheme: 'dark' } as const;
  expect(designAddress('/designs/ki-start-375.html', view, 'leer')).toBe(
    'file:///designs/ki-start-375.html?theme=dark&zustand=leer',
  );
  expect(designAddress('/designs/ki-start-375.html', view, undefined)).not.toContain('zustand');
  const opened = { root: true, theme: 'dark', state: 'leer' };
  expect(pageProblem(opened, view, 'leer')).toBeNull();
  expect(pageProblem({ ...opened, state: undefined }, view, 'leer')).toBe('the design has no state leer');
  expect(pageProblem(opened, view, undefined)).toBe('the design opened in the state leer');
  expect(pageProblem({ ...opened, theme: 'light' }, view, 'leer')).toBe('the design page has no dark theme');
  expect(pageProblem({ ...opened, root: false }, view, 'leer')).toBe('the design page did not render');
});

test('a screen is compared at every width of its layout, or of the design where it has none', () => {
  expect(comparedWidths('admin-kunden', 'page')).toEqual([1920, 1280, 375]);
  expect(comparedWidths('admin-kunden', 'dialog')).toEqual([1920, 1280, 375]);
  expect(comparedWidths('buero-abrechnung-auftrag', 'page')).toEqual([1280, 375]);
});

test('a failure of another capture stays out, one that names no capture counts for each', () => {
  const failures = [
    { title: '@ACCEPT shk-betrieb admin-kunden', message: 'no data\nat line 1' },
    { title: '@ACCEPT shk-betrieb buero-kunden', message: 'no session' },
    { title: 'global setup', message: 'no server' },
  ];
  expect(failuresOf(failures, 'admin-kunden', ['admin-kunden', 'buero-kunden'])).toEqual([
    'its test failed: no data',
    'its test failed: no server',
  ]);
});

const ended = (exit: number | null) => ({ endedAt: '2026-12-31T08:00:00.000Z', exit });

test('a run of another tree, a failed command or a run that ended early counts for no view', () => {
  const captureEnd = ended(0);
  const run = { runKey: 'r1', status: 'passed', failures: [], sourceFingerprint: 'a', captureEnd };
  const now = { sourceFingerprint: 'a' };
  expect(runProblems(run, now)).toEqual([]);
  expect(runProblems(run, { sourceFingerprint: 'b' })).toEqual(['run r1 captured another state of the code']);
  expect(runProblems({ ...run, captureEnd: ended(1) }, now)).toEqual(['the capture command exited with 1']);
  expect(runProblems({ ...run, captureEnd: ended(null) }, now)).toEqual(['the capture command was stopped']);
  expect(runProblems({ ...run, captureEnd: undefined }, now)).toEqual([
    'the capture command of run r1 recorded no end',
  ]);
  expect(runProblems({ ...run, status: 'interrupted' }, now)).toEqual(['run r1 ended as interrupted']);
  // A failed test is named by failuresOf, for its own capture only.
  expect(runProblems({ ...run, status: 'failed', failures: [{}] }, now)).toEqual([]);
});

test('a passed run whose command failed is refused at once and when it is read again', () => {
  type Run = Parameters<typeof runProblems>[0] & { lane: string; suite: string; command: string };
  const passed = (runKey: string, screen: string): Run => ({
    ...{ runKey, lane: 'iteration', suite: 'audit', command: screenComparisonCommand(screen) },
    ...{ status: 'passed', failures: [], sourceFingerprint: 'a' },
  });
  // Stands in for the repository: its capture command leaves these runs and ends as the script says.
  const repositoryRoot = temporaryDirectory('capture-command-');
  for (const [script, refusal] of [
    ['test "$1 $2" = "--compare admin-kunden"', []],
    ['exit 3', ['the capture command exited with 3']],
  ] as const) {
    writeFileSync(
      join(repositoryRoot, 'package.json'),
      JSON.stringify({ scripts: { 'test:audit:focused': `sh -c '${script}' capture` } }),
    );
    const archive = [passed('older', 'admin-kunden')];
    const captured = captureRun('admin-kunden', {
      repositoryRoot,
      runs: () => {
        const known = [...archive];
        if (known.length === 1) archive.push(passed('new', 'admin-kunden'), passed('other', 'admin-kunde'));
        return known;
      },
      record: (runKey, captureEnd) => {
        const run = { ...passed(runKey, 'admin-kunden'), captureEnd };
        archive.splice(
          archive.findIndex((entry) => entry.runKey === runKey),
          1,
          run,
        );
        return run;
      },
    });
    const again = archive.find(({ runKey }) => runKey === 'new');
    expect(again).toEqual(captured);
    expect(runProblems(captured, { sourceFingerprint: 'a' })).toEqual([...refusal]);
  }
  const record = (): Run => passed('new', 'admin-kunden');
  expect(() => captureRun('admin-kunden', { repositoryRoot, runs: () => [], record })).toThrow(
    'The capture left no run',
  );
});

test('a view counts as captured only with its measurements and the very picture its passed test took', () => {
  const folder = mkdtempSync(join(tmpdir(), 'recorded-views-'));
  try {
    mkdirSync(join(folder, 'drift'), { recursive: true });
    mkdirSync(join(folder, 'acceptance/shk-betrieb'), { recursive: true });
    const name = ({ width, scheme }: View): string => `admin-kunden-${width}-${scheme}`;
    const views: View[] = [1920, 1280, 375].flatMap((width) => [
      { width, scheme: 'light' as const },
      { width, scheme: 'dark' as const },
    ]);
    const target = { capture: 'admin-kunden', pattern: 'list-page', views };
    const [whole, unmeasured, absent, failed, replaced, unlisted] = views;
    const entries = views.map((view) => ({
      file: `shk-betrieb/${name(view)}.png`,
      status: view === failed ? 'failed' : 'passed',
      sha256: createHash('sha256').update(name(view)).digest('hex'),
    }));
    for (const view of views) {
      const { width, scheme } = view;
      if (view !== unmeasured)
        writeFileSync(
          join(folder, `drift/${name(view)}.json`),
          JSON.stringify({ screen: 'admin-kunden', ...shown({ width, scheme }) }),
        );
      if (view !== absent)
        writeFileSync(
          join(folder, `acceptance/shk-betrieb/${name(view)}.png`),
          view === replaced ? 'another picture' : name(view),
        );
    }
    expect(recordedViews(folder, 'admin-kunden', target)).toEqual([]);
    const listed = entries.filter((_, index) => views[index] !== unlisted);
    writeFileSync(join(folder, 'acceptance/index.json'), JSON.stringify({ version: 1, entries: listed }));
    const screen = recordedViews(folder, 'admin-kunden', target);
    expect(screen.map(({ width, scheme }) => ({ width, scheme }))).toEqual(
      views.filter((view) => view === whole),
    );
    expect(screen[0]?.parts).toEqual(PARTS);
    const design = views.map((view) => drawn(view));
    expect(
      compareScreen([capture({ views, screen, design })]).missing.map(({ what, views }) => [what, views]),
    ).toEqual([['the screen was not captured', views.slice(1)]]);
    for (const [of, other] of [
      ['admin-kunden', { ...target, capture: 'buero-kunden' }],
      ['admin-auftraege', target],
      ['admin-kunden', { ...target, pattern: 'dialog' }],
    ] as const)
      expect(recordedViews(folder, of, other)).toEqual([]);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('a design page is opened at its own width only, and an absent one is named', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'design-pages-'));
  const browser = { newContext: () => Promise.reject(new Error('the browser was opened')) };
  const measure = (width: number): Promise<DesignView> =>
    measureDesign(browser, {
      pages: folder,
      mockup: 'auftraege',
      view: { width, scheme: 'dark' },
      state: undefined,
      image: join(folder, 'design.png'),
    });
  try {
    writeFileSync(join(folder, 'auftraege-1280.html'), '');
    await expect(measure(1280)).rejects.toThrow('the browser was opened');
    expect(await measure(375)).toEqual({
      width: 375,
      scheme: 'dark',
      problem: 'the design page auftraege-375.html is absent',
    });
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('only a page of this very screen without a layout decides the parts, and a dialog has its own page', () => {
  const own = { pattern: 'list-page', mockup: 'auftraege' } as const;
  const borrowed = { pattern: 'list-page' } as const;
  const list = { layout: undefined, pattern: 'list-page' } as const;
  expect(designOf({ ...list, row: own })).toEqual({ mockup: 'auftraege', designNamesParts: true });
  expect(designOf({ ...list, row: borrowed })).toEqual({ mockup: 'auftraege', designNamesParts: false });
  expect(designOf({ ...list, row: own, layout: {} }).designNamesParts).toBe(false);
  expect(designOf({ row: own, layout: undefined, pattern: 'dialog' })).toEqual({
    mockup: 'formular',
    designNamesParts: false,
  });
});

test('the contact sheet labels each side and shows a missing one as missing', () => {
  const sheet = contactSheet('admin-kunden', [
    {
      capture: 'admin-kunden',
      width: 375,
      scheme: 'dark',
      design: { image: 'design.png' },
      screen: { problem: 'the screen was not captured' },
    },
  ]);
  expect(sheet).toContain('<b>Design</b> 375 dark');
  expect(sheet).toContain('<b>Screen</b> 375 dark');
  expect(sheet).toContain('Missing: the screen was not captured');
});
