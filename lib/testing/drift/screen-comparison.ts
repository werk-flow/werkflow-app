import type { DriftFinding, DriftRule, PartSize } from './grundlagen';

// One screen against its design, without a model (`bun run compare:screen`, docs/technical/drift-guard.md).
// Everything here is plain data: scripts/compare-screen.ts takes the captures, measures the design pages and
// hands both over. A view that was not captured, a design page that is absent, a view without one part on both
// sides and a test that failed are missing, and a comparison with anything missing never passes.

type Scheme = 'light' | 'dark';
/** A state the design draws besides the page with its data, by the design's own name (`?zustand=`). */
export type DesignState = 'laedt' | 'leer' | 'fehler';
export type View = { width: number; scheme: Scheme };

/** What the company run recorded of one capture in one view (tests/audit/support/drift/check.ts). */
export type ScreenView = View & {
  image: string;
  pattern: string;
  roots: readonly string[];
  findings: readonly DriftFinding[];
  parts: readonly PartSize[];
};

/** What the design page of one view shows, or why it shows nothing. */
export type DesignView = View & ({ image: string; parts: readonly PartSize[] } | { problem: string });

/** One capture to compare: its views and the design's, and what its test failed on besides drift. */
export type ComparedCapture = {
  capture: string;
  /** The views it must have: every width and theme of the screen. */
  views: readonly View[];
  screen: readonly ScreenView[];
  design: readonly DesignView[];
  /**
   * The design decides which parts the screen shows: the page draws this very screen, not only its pattern,
   * and no approved layout names the parts, which the drift guard then holds.
   */
  designNamesParts: boolean;
  failures: readonly string[];
};

type Entry = { part: string; design: string; screen: string; where: string };
/** One line of the table: the same difference in every capture and view that shows it. */
type Row = Entry & { captures: readonly string[]; views: readonly View[] };
type Missing = { what: string; captures: readonly string[]; views: readonly View[] };

export type Comparison = {
  /** Compared views, of all that the screen needs. */
  compared: number;
  needed: number;
  differences: readonly Row[];
  missing: readonly Missing[];
  /** A part or a size only one side draws, which the data or the layout can explain: for the eye. */
  unjudged: readonly Row[];
};

const sameView = (a: View, b: View): boolean => a.width === b.width && a.scheme === b.scheme;

/** What the drift guard's rules hold a screen to, for the table's design column. */
const RULES: Readonly<Record<DriftRule, string>> = {
  size: 'a size the registry gives the part',
  type: 'a step of the type scale',
  colour: 'a colour token of the theme',
  glyph: 'an icon or disc Grundlagen shows',
  primary: 'one filled action',
  layout: 'the approved layout',
  font: 'the app’s font files',
};

type Seen<T> = { entry: T; capture: string; view: View };
type Grouped<T> = T & { captures: string[]; views: View[] };

/** Equal entries as one, with every view that has them, and the captures that have them in the same views. */
function merged<T extends object>(seen: readonly Seen<T>[]): Grouped<T>[] {
  // The words differ from view to view when a list shows more rows; the difference is the same.
  const key = (entry: T, ...rest: unknown[]): string =>
    JSON.stringify([{ ...entry, where: undefined }, ...rest]);
  const perCapture = new Map<string, Grouped<T>>();
  for (const { entry, capture, view } of seen) {
    const row = perCapture.get(key(entry, capture)) ?? { ...entry, captures: [capture], views: [] };
    if (!row.views.some((other) => sameView(other, view))) row.views.push(view);
    perCapture.set(key(entry, capture), row);
  }
  const rows = new Map<string, Grouped<T>>();
  for (const row of perCapture.values()) {
    const same = key({ ...row, captures: [] });
    const known = rows.get(same);
    if (known) known.captures.push(...row.captures);
    else rows.set(same, row);
  }
  return [...rows.values()];
}

const sizes = (parts: readonly PartSize[]): string => [...new Set(parts.map(({ size }) => size))].join('; ');

/** The parts of one view, side by side: a size of the screen the design never uses, and a part one side lacks. */
function comparedParts(
  screen: readonly PartSize[],
  design: readonly PartSize[],
  designNamesParts: boolean,
): { differences: Entry[]; unjudged: Entry[] } {
  const differences: Entry[] = [];
  const unjudged: Entry[] = [];
  for (const part of new Set([...design, ...screen].map((entry) => entry.part))) {
    const drawn = design.filter((entry) => entry.part === part);
    const shown = screen.filter((entry) => entry.part === part);
    const strange = shown.filter(({ size }) => !drawn.some((entry) => entry.size === size));
    const unused = drawn.filter(({ size }) => !shown.some((entry) => entry.size === size));
    if (drawn.length === 0)
      unjudged.push({ part, design: 'none', screen: sizes(shown), where: shown[0]?.where ?? '' });
    else if (shown.length === 0)
      (designNamesParts ? differences : unjudged).push({
        part,
        design: sizes(drawn),
        screen: 'none',
        where: '',
      });
    else if (strange.length > 0)
      differences.push(
        ...strange.map(({ size, where }) => ({ part, design: sizes(drawn), screen: size, where })),
      );
    else if (unused.length > 0)
      unjudged.push({ part, design: sizes(unused), screen: sizes(shown), where: '' });
  }
  return { differences, unjudged };
}

/** Compares every view of every capture; what cannot be compared is named in `missing`. */
export function compareScreen(captures: readonly ComparedCapture[]): Comparison {
  const differences: Seen<Entry>[] = [];
  const unjudged: Seen<Entry>[] = [];
  const missing: Seen<{ what: string }>[] = [];
  let compared = 0;
  for (const { capture, views, screen, design, designNamesParts, failures } of captures)
    for (const view of views) {
      const at = <T>(entry: T): Seen<T> => ({ entry, capture, view });
      const shown = screen.find((entry) => sameView(entry, view));
      const drawn = design.find((entry) => sameView(entry, view));
      missing.push(...failures.map((what) => at({ what })));
      if (!shown) missing.push(at({ what: 'the screen was not captured' }));
      if (!drawn || 'problem' in drawn)
        missing.push(at({ what: drawn ? drawn.problem : 'no design was measured' }));
      if (!shown) continue;
      const { pattern, roots, findings } = shown;
      if (roots.length !== 1 || roots[0] !== pattern)
        differences.push(
          at({ part: 'page part', design: pattern, screen: roots.join(', ') || 'none', where: '' }),
        );
      for (const { rule, found, where } of findings)
        differences.push(at({ part: rule, design: RULES[rule], screen: found, where }));
      if (!drawn || 'problem' in drawn) continue;
      if (shown.parts.some(({ part }) => drawn.parts.some((entry) => entry.part === part))) compared += 1;
      else missing.push(at({ what: 'screen and design share no part to compare' }));
      const parts = comparedParts(shown.parts, drawn.parts, designNamesParts);
      differences.push(...parts.differences.map(at));
      unjudged.push(...parts.unjudged.map(at));
    }
  return {
    compared,
    needed: captures.reduce((sum, { views }) => sum + views.length, 0),
    differences: merged(differences),
    missing: merged(missing),
    unjudged: merged(unjudged),
  };
}

/** Nothing differs and nothing is missing. A comparison of no view at all proves nothing. */
export const matches = ({ needed, differences, missing }: Comparison): boolean =>
  needed > 0 && differences.length === 0 && missing.length === 0;

/** One view in words, as the contact sheet labels it. */
export const viewName = ({ width, scheme }: View): string => `${width} ${scheme}`;

/** The views by width, widest first; a theme is named only where the other one is absent. */
function viewNames(views: readonly View[]): string {
  const widths = [...new Set(views.map(({ width }) => width))].toSorted((a, b) => b - a);
  return widths
    .map((width) => {
      const schemes = views.filter((view) => view.width === width).map(({ scheme }) => scheme);
      return schemes.length > 1 ? `${width}` : `${width} ${schemes.join('')}`;
    })
    .join(', ');
}

const cell = (text: string): string => text.replaceAll('|', '\\|').replace(/\s+/g, ' ').trim() || '–';
const table = (head: readonly string[], rows: readonly (readonly string[])[]): string[] => [
  `| ${head.join(' | ')} |`,
  `| ${head.map(() => '---').join(' | ')} |`,
  ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`),
];

const partRows = (rows: readonly Row[]): string[] =>
  table(
    ['#', 'Captures', 'Part', 'Design', 'Screen', 'Example', 'Views (px, both themes unless named)'],
    rows.map((row, index) => [
      `${index + 1}`,
      row.captures.join(', '),
      row.part,
      row.design,
      row.screen,
      row.where,
      viewNames(row.views),
    ]),
  );

/** The comparison as Markdown: the table, what is missing, what the eye judges and what nothing here measures. */
export function comparisonReport(screen: string, comparison: Comparison): string {
  const { compared, needed, differences, missing, unjudged } = comparison;
  const verdict = matches(comparison) ? 'MATCHES' : missing.length > 0 ? 'INCOMPLETE' : 'DIFFERS';
  return [
    `# ${screen}: ${verdict}`,
    '',
    `Views compared: ${compared} of ${needed}. Differences: ${differences.length}. Missing: ${missing.length}. To judge by eye: ${unjudged.length}.`,
    ...(differences.length > 0 ? ['', '## Differences', '', ...partRows(differences)] : []),
    ...(missing.length > 0
      ? [
          '',
          '## Missing: never a pass',
          '',
          ...table(
            ['Captures', 'What', 'Views'],
            missing.map(({ captures, what, views }) => [captures.join(', '), what, viewNames(views)]),
          ),
        ]
      : []),
    ...(unjudged.length > 0
      ? ['', '## Judge by eye: only one side draws it', '', ...partRows(unjudged)]
      : []),
    '',
    '## Not measured',
    '',
    UNMEASURED,
    ...(matches(comparison) ? [] : ['', '## After a fix', '', recheck(screen, comparison)]),
    '',
  ].join('\n');
}

/** What one fix needs checked again: this screen for its own files, the other screens for shared ones. */
const recheck = (screen: string, { needed }: Comparison): string =>
  `Run \`bun run compare:screen ${screen}\` again: it captures these ${needed} views and no other screen. A fix in a shared part or in \`app/globals.css\` can move other screens too: \`bun run check:changed\` and the pull request's \`audit:visual\` check those.`;

const UNMEASURED =
  'Wording and data, spacing inside a region, which icon or colour token stands where, images, hover, focus and pressed states, and every state without a capture. Judge them on the contact sheet and with the acceptance checks.';
