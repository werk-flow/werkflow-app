import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium, type Browser } from '@playwright/test';
import { z } from '../lib/zod';
import { comparedWidths, comparisonGrep, failuresOf } from '../lib/testing/drift/compare-run';
import { contactSheet, type SheetPair } from '../lib/testing/drift/contact-sheet';
import {
  compareScreen,
  comparisonReport,
  matches,
  type ComparedCapture,
  type DesignView,
  type ScreenView,
  type View,
} from '../lib/testing/drift/screen-comparison';
import { SCREEN_TABLE, mockupOf } from '../lib/testing/drift/screen-table';
import { calculateBuildInputs } from '../lib/testing/evidence/build-identity';
import { browserRunPaths } from '../lib/testing/runs/run-paths';
import { companyExamples } from '../tests/audit/support/company/examples';
import { COMPANY_SCREENS } from '../tests/audit/support/company/screens';
import { captureTarget } from '../tests/audit/support/drift/check';
import { measureDesign } from '../tests/audit/support/drift/design-pages';
import { listRunManifests, type RunManifest } from '../tests/golden/support/run-state';

/**
 * `bun run compare:screen <screen> [--run <run key>] [--designs <folder>]`: every measured difference of one
 * screen from its design, in one table and one contact sheet (docs/technical/drift-guard.md). No model and
 * no service judges anything. It exits 0 only when every view was compared and nothing differs.
 */
const repositoryRoot = resolve(import.meta.dir, '..');
const SCHEMES = ['light', 'dark'] as const;
const USAGE = 'Usage: bun run compare:screen <screen> [--run <run key>] [--designs <folder>]';

const finding = z.object({
  rule: z.enum(['size', 'type', 'colour', 'glyph', 'primary', 'layout', 'font']),
  found: z.string(),
  where: z.string(),
});
const part = z.object({ part: z.string(), size: z.string(), where: z.string() });
/** A view's evidence as tests/audit/support/drift/check.ts writes it. */
const evidence = z.object({
  width: z.number(),
  scheme: z.enum(SCHEMES),
  pattern: z.string(),
  roots: z.array(z.string()),
  findings: z.array(finding),
  parts: z.array(part),
});

const seconds = (since: number): string => `${((Date.now() - since) / 1000).toFixed(1)} s`;

/** The private design archive in the planning repository beside the main checkout, never inside this one. */
function designPages(): string {
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
  }).trim();
  return resolve(dirname(common), '../werkflow-planning/ops/e17/semifinal/pages');
}

type Target = {
  capture: string;
  mockup: string;
  state: 'loading' | undefined;
  designNamesParts: boolean;
  views: View[];
};

/** The captures of a screen, each with the views and the design page it is compared with. */
function targetsOf(screen: string): Target[] {
  if (!SCREEN_TABLE[screen])
    throw new Error(`No screen ${JSON.stringify(screen)} in lib/testing/drift/screen-table.ts. ${USAGE}`);
  const targets = companyExamples(COMPANY_SCREENS).filter(({ screenId }) => screenId === screen);
  if (targets.length === 0) throw new Error(`The made-up company has no capture of ${screen}.`);
  return targets.map(({ screen: { id, dialog, state } }) => {
    const view = dialog ? 'dialog' : 'page';
    const { row, layout, pattern } = captureTarget(screen, { id, view });
    return {
      capture: id,
      // A dialog over a list has the dialog's design, not the list's.
      mockup: mockupOf(pattern === 'dialog' && row.pattern !== 'dialog' ? { pattern } : row),
      state,
      designNamesParts: pattern === row.pattern && row.mockup !== undefined && layout === undefined,
      views: comparedWidths(screen, view).flatMap((width) => SCHEMES.map((scheme) => ({ width, scheme }))),
    };
  });
}

const designImage = ({ mockup, state }: Target, { width, scheme }: View): string =>
  `design-${mockup}${state ? `-${state}` : ''}-${width}-${scheme}.png`;

/** Measures the design of every capture, each design page once: captures often share one. */
async function measureDesigns(
  browser: Browser,
  targets: readonly Target[],
  pages: string,
  folder: string,
): Promise<Map<string, DesignView[]>> {
  const pending = new Map<string, Promise<DesignView>>();
  const measured = new Map<string, DesignView[]>();
  for (const target of targets) {
    const { mockup, state } = target;
    const views = target.views.map((view) => {
      const image = resolve(folder, designImage(target, view));
      const known = pending.get(image) ?? measureDesign(browser, { pages, mockup, view, state, image });
      pending.set(image, known);
      return known;
    });
    measured.set(target.capture, await Promise.all(views));
  }
  return measured;
}

/** Runs the company captures of the screen; Boat takes them when it can (lib/testing/boat/focused-on-boat.ts). */
function capture(captures: readonly string[]): RunManifest {
  const grep = comparisonGrep(captures);
  const known = new Set(listRunManifests().map(({ runKey }) => runKey));
  spawnSync(process.execPath, ['run', 'test:audit:focused', '--grep', grep], {
    cwd: repositoryRoot,
    stdio: 'inherit',
  });
  const run = listRunManifests().findLast((entry) => !known.has(entry.runKey) && entry.grep === grep);
  if (!run) throw new Error('The capture left no run, so nothing was compared. Its output above says why.');
  return run;
}

function recordedRun(runKey: string): RunManifest {
  const run = listRunManifests().find((entry) => entry.runKey === runKey);
  if (!run) throw new Error(`No run ${runKey} under .agent-logs/playwright-runs.`);
  return run;
}

/** Why no view of a run counts: it did not pass and names no failed test, or it shows other code. */
function runProblems({ runKey, status, failures, buildInputs }: RunManifest): string[] {
  const problems: string[] = [];
  if (status !== 'passed' && failures.length === 0) problems.push(`run ${runKey} ended as ${status}`);
  if (buildInputs?.sourceDigest !== calculateBuildInputs(repositoryRoot).sourceDigest)
    problems.push(`run ${runKey} captured the app at another state of the code`);
  return problems;
}

/** The recorded views of a capture that also have their image. */
function screenViews(run: RunManifest, { capture: id, views }: Target): ScreenView[] {
  const { directory } = browserRunPaths(repositoryRoot, run.runKey);
  return views.flatMap(({ width, scheme }) => {
    const name = `${id}-${width}-${scheme}`;
    const recorded = resolve(directory, 'drift', `${name}.json`);
    const image = resolve(directory, 'acceptance/shk-betrieb', `${name}.png`);
    if (!existsSync(recorded) || !existsSync(image)) return [];
    return [{ image, ...evidence.parse(JSON.parse(readFileSync(recorded, 'utf8'))) }];
  });
}

/** Writes the contact sheet as a page of full-size images and as one image. */
async function writeSheet(
  browser: Browser,
  screen: string,
  captures: readonly ComparedCapture[],
  folder: string,
): Promise<string> {
  const pairs = captures.flatMap(({ capture: id, views, screen: shownViews, design }) =>
    views.map((view): SheetPair => {
      const same = (other: View): boolean => other.width === view.width && other.scheme === view.scheme;
      const drawn = design.find(same);
      const shown = shownViews.find(same);
      return {
        capture: id,
        ...view,
        design:
          drawn && 'parts' in drawn
            ? { image: relative(folder, drawn.image) }
            : { problem: drawn?.problem ?? 'no design was measured' },
        screen: shown ? { image: relative(folder, shown.image) } : { problem: 'the screen was not captured' },
      };
    }),
  );
  const html = resolve(folder, 'contact-sheet.html');
  writeFileSync(html, contactSheet(`${screen}: design and screen`, pairs));
  const page = await browser.newPage({ viewport: { width: 2000, height: 1000 } });
  await page.goto(pathToFileURL(html).href);
  const image = resolve(folder, 'contact-sheet.png');
  await page.screenshot({ path: image, fullPage: true });
  await page.close();
  return image;
}

async function main(): Promise<number> {
  const started = Date.now();
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { run: { type: 'string' }, designs: { type: 'string' } },
  });
  const [screen] = positionals;
  if (!screen || positionals.length > 1) throw new Error(USAGE);
  const targets = targetsOf(screen);
  const ids = targets.map((target) => target.capture);
  const folder = resolve(repositoryRoot, '.agent-logs/screen-comparison', `${screen}-${started}`);
  mkdirSync(folder, { recursive: true });
  const browser = await chromium.launch();
  try {
    const designs = await measureDesigns(browser, targets, values.designs ?? designPages(), folder);
    const drawn = [...designs.values()].flat();
    if (!drawn.some((view) => 'parts' in view)) {
      const problems = new Set(drawn.map((view) => ('problem' in view ? view.problem : '')));
      throw new Error(`Nothing to compare with: ${[...problems].join('; ')}.`);
    }
    const designed = seconds(started);
    const captureStart = Date.now();
    const run = values.run ? recordedRun(values.run) : capture(ids);
    const captured = seconds(captureStart);
    const problems = runProblems(run);
    const captures = targets.map(
      (target): ComparedCapture => ({
        ...target,
        screen: screenViews(run, target),
        design: designs.get(target.capture) ?? [],
        failures: [...failuresOf(run.failures, target.capture, ids), ...problems],
      }),
    );
    const comparison = compareScreen(captures);
    const report = comparisonReport(screen, comparison);
    writeFileSync(resolve(folder, 'comparison.md'), report);
    const sheet = await writeSheet(browser, screen, captures, folder);
    console.log(`\n${report}`);
    console.log(`Contact sheet: ${sheet}`);
    console.log(`Run ${run.runKey}. Took ${seconds(started)}: design ${designed}, capture ${captured}.`);
    return matches(comparison) ? 0 : 1;
  } finally {
    await browser.close();
  }
}

process.exitCode = await main();
