import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from '../../zod';
import { LAYOUTS, layoutWidths } from './layouts';
import type { ScreenView, View } from './screen-comparison';
import { mockupOf } from './screen-table';

// What `bun run compare:screen` (scripts/compare-screen.ts) asks of the company run it starts, and reads
// from it. `--compare` marks that run (lib/testing/runner/screen-comparison-run.ts).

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
 * Why no view of a run counts: its command failed, it did not pass and names no failed test, or it measured
 * another tree. Layouts, measures and the company's data decide a capture as much as the app does, so the
 * whole tree counts. `exit` is null for a command that a signal stopped, and 0 for a run read with `--run`.
 */
export function runProblems(
  run: { runKey: string; status: string; failures: readonly unknown[]; sourceFingerprint: string },
  current: { sourceFingerprint: string; exit: number | null },
): string[] {
  const { runKey, status, failures, sourceFingerprint } = run;
  const problems: string[] = [];
  if (current.exit !== 0)
    problems.push(
      `the capture command ${current.exit === null ? 'was stopped' : `exited with ${current.exit}`}`,
    );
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
  width: z.number(),
  scheme: z.enum(['light', 'dark']),
  pattern: z.string(),
  roots: z.array(z.string()),
  findings: z.array(finding),
  parts: z.array(z.object({ part: z.string(), size: z.string(), where: z.string() })),
});

/** The views a run recorded of a capture. One without its measurements or its picture was not captured. */
export function recordedViews(runDirectory: string, capture: string, views: readonly View[]): ScreenView[] {
  return views.flatMap(({ width, scheme }) => {
    const name = `${capture}-${width}-${scheme}`;
    const recorded = resolve(runDirectory, 'drift', `${name}.json`);
    const image = resolve(runDirectory, 'acceptance/shk-betrieb', `${name}.png`);
    if (!existsSync(recorded) || !existsSync(image)) return [];
    return [{ image, ...evidence.parse(JSON.parse(readFileSync(recorded, 'utf8'))) }];
  });
}
