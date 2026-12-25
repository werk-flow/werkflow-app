// Rule test: state colors and signs have one owner; legacy mappings can only disappear.
// check:changed scans {app,components,hooks,lib}/**/*.{ts,tsx} lib/ui/status-map-baseline.json
import { isColorUtility } from '../../eslint-rules/ui-rules.mjs';
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import ts from 'typescript';
import { listProductSources, repositoryRoot } from './product-sources';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { liveViewProgram, liveValueDeclaration, liveBindingValue } from './live-view-program';
import baseline from '../ui/status-map-baseline.json';

const STATUS_HOME = 'components/auftraege/status-classes.ts';
const VARIANTS = new Set(['secondary', 'success', 'warning', 'destructive', 'outline', 'ghost']);

function stateColorMappings(file: string, text?: string, program?: ts.Program): string[] {
  if (file === STATUS_HOME || file.startsWith('components/ui/')) return [];
  const scanned = program ?? liveViewProgram([file], (path) => (path === file ? (text ?? null) : null));
  const source = scanned.getSourceFile(file);
  if (!source) throw new Error(`Missing status-color source: ${file}`);
  const checker = scanned.getTypeChecker();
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
    let styleOwner: ts.Node | undefined = owner;
    while (
      styleOwner &&
      !ts.isVariableDeclaration(styleOwner) &&
      !ts.isFunctionDeclaration(styleOwner) &&
      !ts.isFunctionExpression(styleOwner) &&
      !ts.isArrowFunction(styleOwner)
    )
      styleOwner = styleOwner.parent;
    const styleName =
      styleOwner && ts.isVariableDeclaration(styleOwner)
        ? `${styleOwner.name.getText(source)} ${styleOwner.type?.getText(source) ?? ''}`
        : styleOwner && (ts.isFunctionDeclaration(styleOwner) || ts.isFunctionExpression(styleOwner))
          ? `${styleOwner.name?.text ?? ''} ${styleOwner.type?.getText(source) ?? ''}`
          : styleOwner && ts.isArrowFunction(styleOwner)
            ? `${ts.isVariableDeclaration(styleOwner.parent) ? styleOwner.parent.name.getText(source) : ''} ${styleOwner.type?.getText(source) ?? ''}`
            : '';
    const styleWords = styleName
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[^a-z]+/);
    const stylingEvidence =
      styleWords.includes('badge') && (styleWords.includes('variant') || styleWords.includes('variants'));
    const badgeTag =
      ts.isJsxAttribute(node) &&
      (ts.isJsxOpeningElement(node.parent.parent) || ts.isJsxSelfClosingElement(node.parent.parent))
        ? node.parent.parent.tagName
        : undefined;
    const badgeDeclaration = badgeTag ? liveValueDeclaration(checker, badgeTag) : undefined;
    const registryBadge = badgeDeclaration?.getSourceFile().fileName === 'components/ui/badge.tsx';
    const badgeStyle =
      ts.isJsxAttribute(node) &&
      ['className', 'variant'].includes(node.name.getText(source)) &&
      (ts.isJsxOpeningElement(node.parent.parent) || ts.isJsxSelfClosingElement(node.parent.parent)) &&
      (registryBadge || (!badgeDeclaration && node.parent.parent.tagName.getText(source) === 'Badge'));
    if (/status|state|priority|urgency/i.test(decision) || badgeStyle) {
      let colors = false;
      const seen = new Set<ts.Node>();
      function literals(child: ts.Node): void {
        if (seen.has(child)) return;
        seen.add(child);
        if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isTypeNode(child)) return;
        if (ts.isConditionalExpression(child)) {
          literals(child.whenTrue);
          literals(child.whenFalse);
          return;
        }
        if (ts.isSwitchStatement(child)) {
          for (const clause of child.caseBlock.clauses)
            for (const statement of clause.statements) literals(statement);
          return;
        }
        if (ts.isIfStatement(child)) {
          literals(child.thenStatement);
          if (child.elseStatement) literals(child.elseStatement);
          return;
        }
        if (ts.isFunctionLike(child)) {
          const returns = (part: ts.Node): void => {
            if (ts.isReturnStatement(part)) {
              if (part.expression) literals(part.expression);
              return;
            }
            if (part !== child && ts.isFunctionLike(part)) return;
            ts.forEachChild(part, returns);
          };
          if (ts.isArrowFunction(child) && !ts.isBlock(child.body)) literals(child.body);
          else returns(child);
          return;
        }
        if (ts.isPropertyAssignment(child)) {
          literals(child.initializer);
          return;
        }
        if (
          ts.isCallExpression(child) &&
          liveValueDeclaration(checker, child.expression)?.getSourceFile().fileName === STATUS_HOME
        )
          return;
        if (ts.isIdentifier(child) || ts.isPropertyAccessExpression(child)) {
          const declaration = liveValueDeclaration(checker, child);
          if (
            !declaration ||
            declaration.getSourceFile().fileName === STATUS_HOME ||
            declaration.getSourceFile().fileName.startsWith('components/ui/')
          )
            return;
          const value = ts.isPropertyAssignment(declaration)
            ? declaration.initializer
            : liveBindingValue(checker, declaration);
          if (ts.isFunctionLike(declaration)) literals(declaration);
          else if (value) literals(value);
          return;
        }
        if (
          ts.isStringLiteralLike(child) &&
          (child.text.split(/\s+/).some((token) => isColorUtility(token)) ||
            (VARIANTS.has(child.text) &&
              (badgeStyle
                ? ts.isJsxAttribute(node) &&
                  node.name.getText(source) === 'variant' &&
                  ['success', 'warning', 'destructive'].includes(child.text)
                : stylingEvidence)))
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
  const files = listProductSources(['app', 'components', 'hooks', 'lib']);
  const sources = new Map(files.map((file) => [file, readFileSync(resolve(repositoryRoot, file), 'utf8')]));
  const program = liveViewProgram(files, (file) => sources.get(file) ?? null);
  const actual = files.flatMap((file) => stateColorMappings(file, undefined, program)).sort();
  expect(actual).toEqual(baseline);
});

test('new domains cannot define local state colors or badge variants', () => {
  for (const text of [
    'function getTone(status: string) { if (status === "done") return "bg-success-soft"; return "bg-warning-soft"; } const P = () => <Badge className={getTone(status)}>Fertig</Badge>;',
    'function getBadgeVariant(status: string): BadgeProps["variant"] { return status === "done" ? "success" : "warning"; }',
    'const WAITING = "bg-warning-soft"; const STATUS_CLASSES = { pending: WAITING };',
    'const FAMILY = { pending: "warning" }; const { pending } = FAMILY; const STATUS_VARIANTS: Record<State, BadgeProps["variant"]> = { waiting: pending };',
    'const P = () => <Badge variant="success">Fertig</Badge>;',
    'const COLORS: Record<OrderStatus, string> = { pending: "bg-warning-soft" };',
    'const STATUS = { pending: "bg-warning-soft text-warning-soft-foreground" };',
    'const statusVariant: BadgeProps["variant"] = state === "done" ? "success" : "secondary";',
    'function color(status: string) { switch (status) { case "done": return "bg-success-soft"; default: return "bg-secondary"; } }',
  ])
    expect(stateColorMappings('components/probe.tsx', text)).toHaveLength(1);
  for (const text of [
    'function classifyDelivery(status: string) { return status === "delivered" ? "success" : "error"; }',
    'function deliveryClass(status: string) { return status === "delivered" ? "success" : "error"; }',
    'function attemptResult(status: string) { return status === "delivered" ? "success" : "error"; }',
    'const P = () => <button disabled={status === "success" ? true : false} />;',
    'const STATUS_LABELS = { done: "Fertig", "success": "Erledigt" };',
    'const COLOR = "bg-warning-soft"; function local(COLOR: string) { const STATUS_LABELS = { done: COLOR }; }',
  ])
    expect(stateColorMappings('components/probe.tsx', text)).toEqual([]);
});

test('renamed registry Badge bindings still enforce the status owner', () => {
  for (const name of ['Badge', 'DeliveryBadge']) {
    const text = `import { Badge as ${name} } from "@/components/ui/badge";
      function getTone(status: string) { if (status === "done") return "bg-success-soft"; return "bg-warning-soft"; }
      const P = () => <${name} className={getTone(status)}>Fertig</${name}>;`;
    const sources = new Map([
      ['components/probe.tsx', text],
      ['components/ui/badge.tsx', 'export function Badge() { return null; }'],
    ]);
    expect(
      stateColorMappings(
        'components/probe.tsx',
        undefined,
        liveViewProgram([...sources.keys()], (file) => sources.get(file) ?? null),
      ),
    ).toHaveLength(1);
  }
});

/** The product sources that a pattern matches. */
const filesWith = (pattern: RegExp): string[] =>
  listProductSources(['app', 'components', 'hooks', 'lib']).filter((file) =>
    pattern.test(readFileSync(resolve(repositoryRoot, file), 'utf8')),
  );

test('only the registry reads a state color from the map', () => {
  // Elsewhere: render <StatusPill domain state> or <Marker name>, which leave no color to choose.
  expect(filesWith(/\bstatusPillColor\b/)).toEqual([STATUS_HOME, 'components/ui/badge.tsx']);
  expect(filesWith(/\bfamilyColor\b/)).toEqual([
    STATUS_HOME,
    'components/ui/figure-marker.tsx',
    'components/ui/marker.tsx',
  ]);
});

test('each sign has one owner', () => {
  // A glyph without its family's color, or on something that is no state, would read as that state.
  // Elsewhere: render <StatusPill>, <Marker> or <KindIcon>, and add a missing name to its list.
  expect(filesWith(/\bglyph-(?:open|planned|running|waiting|done|parked|problem)\b/)).toEqual([STATUS_HOME]);
  expect(filesWith(/\bglyph-(?!(?:open|planned|running|waiting|done|parked|problem)\b)/)).toEqual([
    'components/ui/kind-icon.tsx',
    'components/ui/marker.tsx',
  ]);
  // The dot for running work: render <LiveDot>. Another pulse is `animate-live`.
  expect(filesWith(/\banimate-ping\b/)).toEqual(['components/ui/live-dot.tsx']);
  // A round of a kind symbol's size without a border: render <KindIcon>. The delete dialog's round is a warning.
  expect(
    filesWith(
      /(['"`])(?=[^'"`]*\b(?:size-8|size-10|[hw]-8 [hw]-8|[hw]-10 [hw]-10)\b)(?=[^'"`]*\brounded-full\b)(?=[^'"`]*\b(?:justify|place-items)-center\b)(?![^'"`]*\bborder\b)[^'"`]*\1/,
    ),
  ).toEqual(['components/onboarding/delete-account-button.tsx', 'components/ui/kind-icon.tsx']);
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
