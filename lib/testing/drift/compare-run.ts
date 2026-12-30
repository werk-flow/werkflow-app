import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from '../../zod';
import { LAYOUTS, layoutWidths } from './layouts';
import type { ScreenView, View } from './screen-comparison';
import { mockupOf } from './screen-table';

// The company run that `bun run compare:screen` starts (scripts/compare-screen.ts). Its grep marks it, so
// the mark reaches a Boat machine with the command, and the run's manifest records it.

const COMPARISON_GREP = '@ACCEPT shk-betrieb (?:';

/** The widths each page of the design archive is drawn at. */
const DESIGN_WIDTHS = [1920, 1280, 375] as const;

/** Selects exactly these captures of the made-up company, and marks the run as a comparison. */
export const comparisonGrep = (captures: readonly string[]): string =>
  `${COMPARISON_GREP}${captures.join('|')})(?:\\s|$)`;

/**
 * True in a comparison: the run captures every width of the design and records drift instead of failing on
 * it, because the command prints it with every other difference and fails.
 */
export const isComparisonRun = (grep: string | null | undefined): boolean =>
  grep?.startsWith(COMPARISON_GREP) ?? false;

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

/** Why no view of a run counts: it did not pass and names no failed test, or it shows other code. */
export function runProblems(
  run: { runKey: string; status: string; failures: readonly unknown[]; sourceDigest: string | undefined },
  currentDigest: string,
): string[] {
  const { runKey, status, failures, sourceDigest } = run;
  const problems: string[] = [];
  if (status !== 'passed' && failures.length === 0) problems.push(`run ${runKey} ended as ${status}`);
  if (sourceDigest !== currentDigest)
    problems.push(`run ${runKey} captured the app at another state of the code`);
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
  pattern: typeof row.pattern;
}): { mockup: ReturnType<typeof mockupOf>; designNamesParts: boolean } {
  const own = pattern === row.pattern;
  return {
    mockup: mockupOf(own || pattern !== 'dialog' ? row : { pattern }),
    designNamesParts: own && row.mockup !== undefined && layout === undefined,
  };
}

/** The file that draws a design at one width, or that it is absent. */
export function designPage(
  pages: string,
  mockup: string,
  width: number,
): { file: string } | { problem: string } {
  const name = `${mockup}-${width}.html`;
  const file = resolve(pages, name);
  return existsSync(file) ? { file } : { problem: `the design page ${name} is absent` };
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
