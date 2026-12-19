import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { optimize } from '@tailwindcss/node';
import tailwind from '@tailwindcss/postcss';
import postcss, { type ChildNode } from 'postcss';

/**
 * Whether a production build shipped the stylesheet its source compiles to.
 * Turbopack's build cache (`turbopackFileSystemCacheForBuild`, on by default
 * since Next 16) sometimes reuses an older compile of app/globals.css: a build
 * kept the old sheet while its markup used the new rules. The check compiles
 * the source the way postcss.config.mjs does in a production build (Tailwind
 * optimizes there) and compares rule by rule, in order and inside its at-rules.
 */

/** The app's one stylesheet source; its compile is the sheet the layout imports. */
const STYLESHEET_SOURCE = 'app/globals.css';
/** Where `next build` writes its CSS chunks. */
const EMITTED_SHEETS = '.next/static/chunks';

// next/font adds its faces and classes to the same chunk; they come from app/fonts, not from the stylesheet.
const NEXT_FONT_FACE = /^@font-face\{[^]*src:url\(\.\.\/media\//;
const NEXT_FONT_CLASS = /^\.[\w-]+_(?:className|variable)\{/;
// Tailwind writes an infinite radius as the largest float, which Turbopack's minifier caps at the largest integer.
const INFINITE_LENGTH = /\b(?:3\.40282e38|2147480000)px/g;

/**
 * Each rule of a stylesheet in cascade order, wrapped in its enclosing at-rules,
 * after Tailwind's own optimizer minified the sheet, so the source's compile and
 * a built sheet pass through the same transform. next/font's rules are left out.
 */
function sheetRules(css: string): string[] {
  const minified = optimize(css, { minify: true })
    .code.replace(/\/\*![^]*?\*\//g, '')
    .replace(INFINITE_LENGTH, 'infinitepx');
  const rules: string[] = [];
  const collect = (nodes: readonly ChildNode[], open: string, close: string): void => {
    for (const node of nodes) {
      if (node.type === 'atrule' && node.nodes?.some((child) => child.type !== 'decl'))
        collect(node.nodes, `${open}@${node.name} ${node.params}{`, `}${close}`);
      else if (node.type === 'rule' || node.type === 'atrule')
        rules.push(`${open}${node.toString()}${close}`);
    }
  };
  collect(postcss.parse(minified).nodes, '', '');
  return rules.filter((rule) => !NEXT_FONT_FACE.test(rule) && !NEXT_FONT_CLASS.test(rule));
}

export type StylesheetDrift = {
  /** The emitted sheet closest to the source; null when the build emitted no CSS. */
  sheet: string | null;
  /** Rules the source compiles to that the sheet lacks. */
  missing: string[];
  /** Rules the sheet ships that the source no longer compiles to. */
  extra: string[];
  /** The first source rule the sheet ships at another place in the cascade; null when the order matches. */
  moved: string | null;
};

/** The first rule the two orders disagree on, when they hold the same rules. */
function firstMoved(source: readonly string[], sheet: readonly string[]): string | null {
  for (let position = 0; position < Math.max(source.length, sheet.length); position += 1)
    if (source[position] !== sheet[position]) return source[position] ?? sheet[position] ?? null;
  return null;
}

/** The emitted sheet closest to the source rules, with what it lacks, ships beyond them or reorders. */
function stylesheetDrift(
  source: readonly string[],
  sheets: readonly { name: string; rules: readonly string[] }[],
): StylesheetDrift {
  const differences = (drift: StylesheetDrift): number =>
    drift.missing.length + drift.extra.length + (drift.moved === null ? 0 : 1);
  let closest: StylesheetDrift = { sheet: null, missing: [...source], extra: [], moved: null };
  for (const sheet of sheets) {
    const shipped = new Set(sheet.rules);
    const compiled = new Set(source);
    const missing = source.filter((rule) => !shipped.has(rule));
    const extra = sheet.rules.filter((rule) => !compiled.has(rule));
    const drift: StylesheetDrift = {
      sheet: sheet.name,
      missing,
      extra,
      moved: missing.length + extra.length === 0 ? firstMoved(source, sheet.rules) : null,
    };
    if (closest.sheet === null || differences(drift) < differences(closest)) closest = drift;
  }
  return closest;
}

/** Compares the built sheets with a fresh compile of the source in this checkout. */
export async function builtStylesheetDrift(repositoryRoot: string): Promise<StylesheetDrift> {
  const file = resolve(repositoryRoot, STYLESHEET_SOURCE);
  const compiled = await postcss([tailwind({ base: repositoryRoot, optimize: true })]).process(
    readFileSync(file, 'utf8'),
    { from: file },
  );
  const directory = resolve(repositoryRoot, EMITTED_SHEETS);
  const sheets = readdirSync(directory)
    .filter((name) => name.endsWith('.css'))
    .map((name) => ({ name, rules: sheetRules(readFileSync(resolve(directory, name), 'utf8')) }));
  return stylesheetDrift(sheetRules(compiled.css), sheets);
}

/** One line per difference, for a failed build. */
export function describeStylesheetDrift(drift: StylesheetDrift): string {
  if (drift.sheet === null) return `The build emitted no stylesheet for ${STYLESHEET_SOURCE}.`;
  const sample = (rules: readonly string[]): string =>
    rules
      .slice(0, 5)
      .map((rule) => `\n  ${rule.slice(0, 160)}`)
      .join('');
  return [
    `${drift.sheet} does not match ${STYLESHEET_SOURCE}:`,
    drift.missing.length ? ` ${drift.missing.length} rules missing${sample(drift.missing)}` : '',
    drift.extra.length ? ` ${drift.extra.length} rules no longer in the source${sample(drift.extra)}` : '',
    drift.moved === null ? '' : ` the cascade order differs from the source at${sample([drift.moved])}`,
  ].join('');
}

/** The steps of a build that must ship the current stylesheet; scripts/build.ts gives the real ones. */
export type StylesheetBuildSteps = {
  build: () => Promise<number>;
  /** The drift's description, or null when the shipped sheet matches the source. */
  check: () => Promise<string | null>;
  /** Moves Turbopack's build cache aside, so the next build compiles cold. */
  moveCacheAside: () => void;
  warn: (message: string) => void;
};

/**
 * Builds, and rebuilds once cold when the shipped stylesheet does not match
 * its source: Turbopack's build cache can serve an older compile of
 * app/globals.css. A cold build that still ships another sheet fails.
 */
export async function buildWithCurrentStylesheet(steps: StylesheetBuildSteps): Promise<number> {
  const exitCode = await steps.build();
  if (exitCode !== 0) return exitCode;
  const drift = await steps.check();
  if (drift === null) return 0;
  steps.warn(drift);
  steps.warn("Turbopack's build cache served an older compile. Rebuilding once without it.");
  steps.moveCacheAside();
  const rebuilt = await steps.build();
  if (rebuilt !== 0) return rebuilt;
  const remaining = await steps.check();
  if (remaining !== null) throw new Error(`A cold build still ships another stylesheet. ${remaining}`);
  return 0;
}
