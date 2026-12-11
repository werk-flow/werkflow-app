// Rule test: state colors have one owner; legacy mappings can only disappear.
// check:changed scans {app,components,hooks,lib}/**/*.{ts,tsx} lib/ui/status-map-baseline.json
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import ts from 'typescript';
import { listProductSources, parseProductSource, repositoryRoot } from './product-sources';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import baseline from '../ui/status-map-baseline.json';

const STATUS_HOME = 'components/auftraege/status-classes.ts';
const COLOR =
  /(?:^|\s)(?:[\w-]+:)*!?(?:bg|text|border)-(?:secondary|success|warning|destructive|ongoing|brand-purple|muted|foreground|primary|accent|info)(?:[-/\w]*)!?$/;
const VARIANTS = new Set(['secondary', 'success', 'warning', 'destructive', 'outline', 'ghost']);

function stateColorMappings(file: string, text?: string): string[] {
  if (file === STATUS_HOME || file === 'components/ui/badge.tsx' || /\.(?:test|spec)\./.test(file)) return [];
  const source = parseProductSource(file, text);
  const keys: string[] = [];
  const occurrences = new Map<string, number>();
  function visit(node: ts.Node): void {
    // Inspect the smallest owner of a color decision, rather than counting a
    // component once for every function and object nested inside it.
    let owner = node.parent;
    while (ts.isSatisfiesExpression(owner) || ts.isAsExpression(owner) || ts.isParenthesizedExpression(owner))
      owner = owner.parent;
    const decision =
      ts.isObjectLiteralExpression(node) && ts.isVariableDeclaration(owner)
        ? `${owner.name.getText(source)} ${owner.type?.getText(source) ?? ''}`
        : ts.isConditionalExpression(node)
          ? node.condition.getText(source)
          : ts.isSwitchStatement(node)
            ? node.expression.getText(source)
            : ts.isFunctionDeclaration(node) &&
                /(?:status|state|priority|urgency).*(?:class|color|variant)|(?:class|color|variant).*(?:status|state|priority|urgency)/i.test(
                  node.name?.text ?? '',
                )
              ? (node.name?.text ?? '')
              : '';
    const badgeStyle =
      ts.isJsxAttribute(node) &&
      ['className', 'variant'].includes(node.name.getText(source)) &&
      (ts.isJsxOpeningElement(node.parent.parent) || ts.isJsxSelfClosingElement(node.parent.parent)) &&
      node.parent.parent.tagName.getText(source) === 'Badge';
    if (/status|state|priority|urgency/i.test(decision) || badgeStyle) {
      let colors = false;
      function literals(child: ts.Node): void {
        if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) return;
        if (
          ts.isStringLiteralLike(child) &&
          (child.text.split(/\s+/).some((token) => COLOR.test(token)) ||
            (VARIANTS.has(child.text) &&
              (!badgeStyle || ['success', 'warning', 'destructive'].includes(child.text))))
        )
          colors = true;
        ts.forEachChild(child, literals);
      }
      literals(node);
      if (colors) {
        const hash = createHash('sha256').update(node.getText(source)).digest('hex').slice(0, 16);
        const ordinal = (occurrences.get(hash) ?? 0) + 1;
        occurrences.set(hash, ordinal);
        keys.push(`${file}:${hash}:${ordinal}`);
        return;
      }
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(source, visit);
  return keys;
}

test('every state color mapping uses the status owner or is a recorded legacy breach', () => {
  const actual = listProductSources(['app', 'components', 'hooks', 'lib'])
    .flatMap((file) => stateColorMappings(file))
    .sort();
  expect(actual).toEqual(baseline);
});

test('new domains cannot define local state colors or badge variants', () => {
  for (const text of [
    'const P = () => <Badge variant="success">Fertig</Badge>;',
    'const COLORS: Record<OrderStatus, string> = { pending: "bg-warning-soft" };',
    'const STATUS = { pending: "bg-warning-soft text-warning-soft-foreground" };',
    'const statusVariant = state === "done" ? "success" : "secondary";',
    'function color(status: string) { switch (status) { case "done": return "bg-success-soft"; default: return "bg-secondary"; } }',
  ])
    expect(stateColorMappings('components/probe.tsx', text)).toHaveLength(1);
  expect(stateColorMappings('components/probe.tsx', 'const STATUS_LABELS = { done: "Fertig" };')).toEqual([]);
});

// Job, project and work states take their colors from one owner, so a state
// keeps one color on every screen. Four local copies of the map once let
// „In Bearbeitung“ drift; the owner decision of 2026-10-03 gave it its own
// family and moved every copy into the owner.
const OWNER = 'components/auftraege/status-classes.ts';
// A state key of a job, project or work state mapped to a color class.
const LOCAL_STATE_COLOR =
  /\b(?:nicht_bearbeitet|in_bearbeitung|nicht_begonnen|abgeschlossen|not_started|in_progress|execution_complete|handed_over)\s*:\s*(?:\{[^}]*className\s*:\s*)?['"`][^'"`]*\b(?:bg|text)-/;

test('job, project and work state colors live only in their owner', () => {
  const offenders = listProductSources(['app', 'components', 'hooks', 'lib'])
    .filter((file) => file !== OWNER)
    .flatMap((file) =>
      readFileSync(resolve(repositoryRoot, file), 'utf8')
        .split(/\r?\n/)
        .flatMap((line, index) =>
          LOCAL_STATE_COLOR.test(line) || line.includes('ongoing-soft') ? [`${file}:${index + 1}`] : [],
        ),
    );
  expect(offenders).toEqual([]);
});

test('the pattern catches a local state color map', () => {
  expect(LOCAL_STATE_COLOR.test("  in_bearbeitung: 'bg-warning-soft text-warning-soft-foreground',")).toBe(
    true,
  );
  expect(
    LOCAL_STATE_COLOR.test("  in_bearbeitung: { label: 'In Bearbeitung', className: 'bg-warning-soft' },"),
  ).toBe(true);
  expect(LOCAL_STATE_COLOR.test("  in_progress: 'In Bearbeitung',")).toBe(false);
});
