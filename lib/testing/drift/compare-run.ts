import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from '../../zod';
import { comparedScreen, type CaptureEnd } from '../runner/screen-comparison-run';
import { LAYOUTS, layoutWidths } from './layouts';
import type { ScreenView, View } from './screen-comparison';
import { mockupOf } from './screen-table';

// What `bun run compare:screen` (scripts/compare-screen.ts) asks of the company run it starts, and reads
// from it. `--compare` marks that run (lib/testing/runner/screen-comparison-run.ts).

type ComparisonRun = { runKey: string; lane: string; suite: string; command: string };

/**
 * Runs the company captures of the screen, on Boat when it can (lib/testing/boat/focused-on-boat.ts), and
 * records how the command ended in the run it left, so a later `--run` judges it as this comparison does. Boat, for one, imports a passed run before it refuses it for inputs that changed meanwhile.
 */
export function captureRun<Run extends ComparisonRun>(
  screen: string,
  io: {
    repositoryRoot: string;
    runs: () => readonly Run[];
    record: (runKey: string, captureEnd: CaptureEnd) => Run;
  },
): Run {
  const known = new Set(io.runs().map(({ runKey }) => runKey));
  const { status } = spawnSync(process.execPath, ['run', 'test:audit:focused', '--compare', screen], {
    cwd: io.repositoryRoot,
    stdio: 'inherit',
  });
  const run = io.runs().findLast((entry) => !known.has(entry.runKey) && comparedScreen(entry) === screen);
  if (!run) throw new Error('The capture left no run, so nothing was compared. Its output above says why.');
  return io.record(run.runKey, { endedAt: new Date().toISOString(), exit: status });
}

/** The widths each page of the design archive is drawn at. */
const DESIGN_WIDTHS = [1920, 1280, 375] as const;

/** Selects exactly these captures of the made-up company. */
export const comparisonGrep = (captures: readonly string[]): string =>
  `@ACCEPT shk-betrieb (?:${captures.join('|')})(?:\\s|$)`;

/** The widths a comparison takes a capture at: its layout's, or the design's for a capture without one. */
export function comparedWidths(screen: string, view: 'page' | 'dialog'): readonly number[] {
  const layout = LAYOUTS[screen];
  return layout && (view === 'page' || layout.scope === 'layer') ? layoutWidths(layout) : DESIGN_WIDTHS;
}

/** What failed for one of the captures: its own test, or a failure that belongs to none of them. */
export function failuresOf(
  failures: readonly { title: string; message: string }[],
  capture: string,
  captures: readonly string[],
): string[] {
  const names = (title: string, name: string): boolean => title.endsWith(` ${name}`);
  return failures
    .filter(({ title }) => names(title, capture) || !captures.some((name) => names(title, name)))
    .map(({ message }) => `its test failed: ${message.split('\n')[0] ?? ''}`);
}

/**
 * Why no view of a run counts: its capture command failed, was stopped or recorded no end, it did not pass
 * and names no failed test, or it measured another tree. Layouts, measures and the company's data decide a
 * capture as much as the app does, so the whole tree counts.
 */
export function runProblems(
  run: {
    runKey: string;
    status: string;
    failures: readonly unknown[];
    sourceFingerprint: string;
    captureEnd?: CaptureEnd | undefined;
  },
  current: { sourceFingerprint: string },
): string[] {
  const { runKey, status, failures, sourceFingerprint, captureEnd } = run;
  const problems: string[] = [];
  if (!captureEnd) problems.push(`the capture command of run ${runKey} recorded no end`);
  else if (captureEnd.exit === null) problems.push('the capture command was stopped');
  else if (captureEnd.exit !== 0) problems.push(`the capture command exited with ${captureEnd.exit}`);
  if (status !== 'passed' && failures.length === 0) problems.push(`run ${runKey} ended as ${status}`);
  if (sourceFingerprint !== current.sourceFingerprint)
    problems.push(`run ${runKey} captured another state of the code`);
  return problems;
}

/**
 * The design page a capture is compared with, and whether that page decides which parts the screen shows:
 * only where it draws this very screen and no approved layout names the parts. A dialog over a list has
 * the dialog's design, not the list's.
 */
export function designOf({
  row,
  layout,
  pattern,
}: {
  row: Parameters<typeof mockupOf>[0];
  layout: unknown;
  pattern: string;
}): { mockup: ReturnType<typeof mockupOf>; designNamesParts: boolean } {
  const own = pattern === row.pattern;
  return {
    mockup: mockupOf(own || pattern !== 'dialog' ? row : { pattern: 'dialog' }),
    designNamesParts: own && row.mockup !== undefined && layout === undefined,
  };
}

const finding = z.object({
  rule: z.enum(['size', 'type', 'colour', 'glyph', 'primary', 'layout', 'font']),
  found: z.string(),
  where: z.string(),
});
/** A view's evidence as tests/audit/support/drift/check.ts writes it. */
const evidence = z.object({
  screen: z.string(),
  width: z.number(),
  scheme: z.enum(['light', 'dark']),
  pattern: z.string(),
  roots: z.array(z.string()),
  findings: z.array(finding),
  parts: z.array(z.object({ part: z.string(), size: z.string(), where: z.string() })),
});

/** What the comparison reads of the acceptance index (tests/audit/support/acceptance-captures.ts writes it). */
const pictures = z.object({
  entries: z.array(z.object({ file: z.string(), status: z.string(), sha256: z.string() })),
});

/**
 * The views a run recorded of a capture. A view counts only with measurements of this screen in its expected
 * pattern, and with the very picture that the acceptance index holds as passed.
 */
export function recordedViews(
  runDirectory: string,
  screen: string,
  { capture, pattern, views }: { capture: string; pattern: string; views: readonly View[] },
): ScreenView[] {
  const index = resolve(runDirectory, 'acceptance/index.json');
  const { entries } = existsSync(index)
    ? pictures.parse(JSON.parse(readFileSync(index, 'utf8')))
    : { entries: [] };
  return views.flatMap(({ width, scheme }) => {
    const name = `${capture}-${width}-${scheme}`;
    const recorded = resolve(runDirectory, 'drift', `${name}.json`);
    const file = `shk-betrieb/${name}.png`;
    const image = resolve(runDirectory, 'acceptance', file);
    if (!existsSync(recorded) || !existsSync(image)) return [];
    const sha256 = createHash('sha256').update(readFileSync(image)).digest('hex');
    if (!entries.some((entry) => entry.file === file && entry.status === 'passed' && entry.sha256 === sha256))
      return [];
    const { screen: measured, ...view } = evidence.parse(JSON.parse(readFileSync(recorded, 'utf8')));
    return measured === screen && view.pattern === pattern ? [{ image, ...view }] : [];
  });
}
