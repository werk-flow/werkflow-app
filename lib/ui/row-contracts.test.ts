// check:changed scans {app,components}/**/*.tsx
import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { auftraegeColumns } from '@/components/auftraege/list/unified-auftraege-columns';
import { DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS } from '@/lib/jobs/auftraege-table-columns';

const ROOT = join(import.meta.dir, '../..');
const productFiles = ['app', 'components']
  .flatMap((directory) =>
    readdirSync(join(ROOT, directory), { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.tsx'))
      .map((name) => `${directory}/${name.replaceAll('\\', '/')}`),
  )
  .filter((name) => !name.startsWith('components/ui/'));
const sources = new Map(productFiles.map((file) => [file, readFileSync(join(ROOT, file), 'utf8')]));

const PAIRS = [
  ['components/arbeitsvorlagen/template-list-frame.tsx'],
  [
    'components/angebote/leistungen/leistungen-table.tsx',
    'components/angebote/leistungen/leistungen-skeleton.tsx',
    'components/angebote/catalog-skeleton.tsx',
    'components/angebote/catalog-rows.tsx',
  ],
  [
    'components/angebote/leistungspakete/leistungspakete-table.tsx',
    'components/angebote/leistungspakete/leistungspakete-skeleton.tsx',
    'components/angebote/catalog-skeleton.tsx',
    'components/angebote/catalog-rows.tsx',
  ],
  [
    'components/angebote/textbausteine/textbausteine-table.tsx',
    'components/angebote/textbausteine/textbausteine-skeleton.tsx',
    'components/angebote/catalog-skeleton.tsx',
    'components/angebote/catalog-rows.tsx',
  ],
  [
    'components/angebote/offers-rows.tsx',
    'components/angebote/offer-list-skeleton.tsx',
    'components/angebote/offers-columns.tsx',
  ],
  ['components/rechnungen/invoices-list.tsx', 'components/rechnungen/invoices-columns.tsx'],
  ['components/rechnungen/release-queue-rows.tsx', 'components/rechnungen/release-queue-frame.tsx'],
  // An issued invoice's lines and their loading rows.
  [
    'components/rechnungen/invoice-positions-table.tsx',
    'components/rechnungen/invoice-positions-skeleton.tsx',
  ],
  ['components/anfragen/request-list-rows.tsx', 'components/anfragen/request-list-frame.tsx'],
  ['components/rechnungen/open-items-list.tsx', 'components/rechnungen/open-items-parts.tsx'],
  ['components/rechnungen/incoming-list.tsx', 'components/rechnungen/incoming-parts.tsx'],
  [
    'components/rechnungen/accounting-months-list.tsx',
    'components/rechnungen/accounting-months-skeleton.tsx',
  ],
  [
    'components/auftraege/list/unified-auftraege-table.tsx',
    'components/auftraege/list/unified-auftraege-table-skeleton.tsx',
    'components/auftraege/list/unified-auftraege-desktop-rows.tsx',
    'components/auftraege/list/unified-auftraege-mobile-cards.tsx',
  ],
  [
    'components/dokumente/document-library-table.tsx',
    'components/dokumente/document-library-columns.tsx',
    'components/dokumente/document-library-table-rows.tsx',
    'components/dokumente/document-library-mobile-list.tsx',
  ],
  [
    'components/dokumente/document-work-context-view.tsx',
    'components/dokumente/document-work-context-columns.tsx',
    'components/dokumente/document-work-context-row-parts.tsx',
  ],
  [
    'components/inventar/inventory-item-table.tsx',
    'components/inventar/inventory-movement-columns.tsx',
    'components/inventar/inventory-movements-view.tsx',
    'components/inventar/inventory-table-columns.tsx',
  ],
  ['components/inventar/order-list-view.tsx', 'components/inventar/order-list-skeleton.tsx'],
  ['components/shared/number-table.tsx'],
  ['components/shared/record-table.tsx'],
  ['components/kunden/clients-table.tsx', 'components/kunden/clients-table-frame.tsx'],
  ['components/mitarbeiter/invitations-table.tsx', 'components/mitarbeiter/invitations-table-columns.tsx'],
  ['components/mitarbeiter/members-table.tsx', 'components/mitarbeiter/members-table-columns.tsx'],
  ['components/mitarbeiter/own-qualification-rows.tsx', 'components/mitarbeiter/own-qualification-frame.tsx'],
  [
    'components/problem-reports/own-problem-report-list.tsx',
    'components/problem-reports/own-problem-report-columns.tsx',
  ],
  [
    'components/service/equipment-list-content.tsx',
    'components/service/service-list-rows.tsx',
    'components/service/service-list-frame.tsx',
  ],
  ['components/support/support-queue.tsx', 'components/support/support-queue-columns.tsx'],
  [
    'components/service/service-case-list-content.tsx',
    'components/service/service-list-rows.tsx',
    'components/service/service-list-frame.tsx',
  ],
  ['components/zeiterfassung/entry-history.tsx', 'components/zeiterfassung/entry-history-skeleton.tsx'],
  ['components/zeiterfassung/time-period-results.tsx', 'components/zeiterfassung/time-list-frame.tsx'],
  ['components/zeiterfassung/time-period-list.tsx', 'components/zeiterfassung/time-list-frame.tsx'],
  [
    'components/zeiterfassung/time-account-overview-lists.tsx',
    'components/zeiterfassung/time-list-frame.tsx',
  ],
] as const;

// The row lists of the Wartung page, each with the file that draws its placeholders through the one
// skeleton they share. A row is a component of its own, in a table and stacked, so no key, identity or
// click marks it: every row of these files counts.
const MAINTENANCE_ROWS = 'components/service/maintenance-rows.tsx';
const MAINTENANCE_LISTS = [
  ['components/service/maintenance-due-list.tsx', 'components/service/maintenance-due-list.tsx'],
  ['components/service/maintenance-billing.tsx', 'components/service/maintenance-billing.tsx'],
  ['components/service/service-report-list.tsx', 'components/service/service-report-list-skeleton.tsx'],
] as const;

// This tab renders the page's personnel payload synchronously. The route's
// initial member tab owns its skeleton; personnel rows still require cards.
const SYNCHRONOUS_TABLES = [
  'components/mitarbeiter/personnel-records-section.tsx',
  // A table of input fields, rendered from its page's payload; the route's
  // loading.tsx owns the skeleton of the whole page.
  'components/shared/field-table.tsx',
  // Direct changes, rendered from the Verlauf's read in
  // entry-history.tsx, whose skeleton and failure cover the section.
  'components/zeiterfassung/direct-entry-changes.tsx',
  // The price history of one Leistung, rendered from the list page's payload
  // inside its dialog; the list's skeleton and failure cover the read.
  'components/angebote/leistungen/leistung-price-dialog.tsx',
  // The price history of one article, rendered from the inventory page's
  // payload inside the article dialog; the page's skeleton covers the read,
  // and a failed read shows „Erneut versuchen“ in the tab.
  'components/inventar/article-prices-panel.tsx',
  // An invoice's deviations from its order. Most invoices show one sentence and no row, so
  // comparison-skeleton.tsx holds that sentence for the section, and a failed read retries there.
  // A row opens nothing on click.
  'components/rechnungen/incoming/comparison.tsx',
];

type Opening = ts.JsxOpeningElement | ts.JsxSelfClosingElement;
function attribute(node: Opening, name: string): ts.JsxAttribute | undefined {
  return node.attributes.properties.find(
    (item): item is ts.JsxAttribute => ts.isJsxAttribute(item) && item.name.getText() === name,
  );
}
function isOpening(node: ts.Node): node is Opening {
  return ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node);
}
function interaction(node: Opening): string {
  const prop = attribute(node, 'interactive');
  if (!prop) return 'false';
  if (!prop.initializer) return 'true';
  const value = prop.initializer;
  const expression = ts.isJsxExpression(value) ? value.expression : value;
  if (!expression) return 'false';
  if (ts.isStringLiteral(expression)) return expression.text;
  const source = expression.getText();
  // A committed row is interactive; a temporary optimistic ID cannot open.
  if (source === '!isPending') return 'true';
  // A row that only shows its preview acts on a click where a preview fits, as its placeholder says.
  if (source === 'Boolean(preview.preview)' || source === 'previewFits') return 'preview';
  // A library row at rest selects; only a running drag that dims or targets it takes that away.
  if (source === "drag ? undefined : 'select'") return 'select';
  if (source === 'true' || source === 'false') return source;
  throw new Error(`Unproven row interaction expression: ${source}`);
}

function rowInteractions(source: string): Array<{ kind: string; skeleton: boolean; value: string }> {
  const syntax = ts.createSourceFile('contract.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const rows: Array<{ kind: string; skeleton: boolean; value: string }> = [];
  function visit(node: ts.Node): void {
    if (isOpening(node)) {
      const name = node.tagName.getText();
      if (['TableRow', 'ListRow', 'SkeletonRows', 'SkeletonTable', 'SkeletonList'].includes(name)) {
        const skeleton = name.startsWith('Skeleton') || Boolean(attribute(node, 'skeleton'));
        const optimistic =
          Boolean(attribute(node, 'data-pending-row')) ||
          attribute(node, 'role')?.initializer?.getText() === '"status"';
        // Extracted rows carry their key on the parent component. An identity
        // cell still distinguishes the record from headers and empty rows.
        const hasIdentity =
          ts.isJsxElement(node.parent) &&
          node.parent.children.some(
            (child) => ts.isJsxElement(child) && attribute(child.openingElement, 'identity'),
          );
        if (
          !optimistic &&
          (name !== 'TableRow' ||
            skeleton ||
            hasIdentity ||
            attribute(node, 'key') ||
            attribute(node, 'onClick'))
        ) {
          rows.push({
            kind: ['ListRow', 'SkeletonList'].includes(name) ? 'card' : 'table',
            skeleton,
            value: interaction(node),
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(syntax);
  return rows;
}

type MaintenanceRow = { kind: 'table' | 'stacked'; skeleton: boolean; value: string };

function maintenanceRows(source: string): MaintenanceRow[] {
  const syntax = ts.createSourceFile('contract.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const rows: MaintenanceRow[] = [];
  function visit(node: ts.Node): void {
    if (isOpening(node)) {
      const name = node.tagName.getText();
      if (name === 'TableRow' || name === 'MaintenanceRowsSkeleton')
        rows.push({ kind: 'table', skeleton: name !== 'TableRow', value: interaction(node) });
      // A stacked row opens what its link names, or what stands below it.
      if (name === 'ListResultRow')
        rows.push({
          kind: 'stacked',
          skeleton: Boolean(attribute(node, 'loading')),
          value: String(Boolean(attribute(node, 'link') ?? attribute(node, 'onToggle'))),
        });
    }
    ts.forEachChild(node, visit);
  }
  visit(syntax);
  return rows;
}

/** The renderings of a list on the Wartung page whose loaded rows are missing or act unlike their skeleton. */
function maintenanceMismatches(list: string, placeholders: string, skeleton: string): string[] {
  const live = maintenanceRows(list).filter((row) => !row.skeleton);
  const loading = maintenanceRows(placeholders + skeleton).filter((row) => row.skeleton);
  const values = (rows: MaintenanceRow[], kind: string) =>
    [...new Set(rows.filter((row) => row.kind === kind).map((row) => row.value))].join();
  return ['table', 'stacked'].filter((kind) => {
    const value = values(live, kind);
    return !value || value !== values(loading, kind);
  });
}

const ROW_TAGS = ['TableRow', 'ListRow'];

/** Where a row prefetches on pointer enter, or a navigating table row skips `rowIntentPrefetch`. */
function rowPrefetchViolations(file: string, source: string): string[] {
  if (!source.includes('router.push') && !source.includes('prefetch')) return [];
  const syntax = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const violations: string[] = [];
  function visit(node: ts.Node): void {
    if (isOpening(node) && ROW_TAGS.includes(node.tagName.getText())) {
      for (const handler of ['onMouseEnter', 'onPointerEnter'])
        if (attribute(node, handler)?.getText().includes('prefetch'))
          violations.push(`${file}: ${handler} prefetches on pointer enter`);
      const click = attribute(node, 'onClick')?.getText();
      const push = click?.match(/router\.push\(([^)]+)\)/)?.[1];
      const warm = `rowIntentPrefetch(() => router.prefetch(${push}))`;
      // A conditional row warms exactly when it can open, for the same destination.
      const guarded = click === `onClick={${push} ? () => router.push(${push}) : undefined}`;
      const intent = node.attributes.properties.some(
        (item) =>
          ts.isJsxSpreadAttribute(item) &&
          item.expression.getText() === (guarded ? `(${push} && ${warm})` : warm),
      );
      if (push && node.tagName.getText() === 'TableRow' && !intent)
        violations.push(`${file}: ${push} does not warm through rowIntentPrefetch`);
    }
    ts.forEachChild(node, visit);
  }
  visit(syntax);
  return violations;
}

function desktopOnly(node: ts.Node): boolean {
  for (let current: ts.Node | undefined = node; current; current = current.parent) {
    const opening = ts.isJsxElement(current)
      ? current.openingElement
      : isOpening(current)
        ? current
        : undefined;
    if (!opening) continue;
    const classes = attribute(opening, 'className')?.initializer?.getText() ?? '';
    if (/\bhidden\b/.test(classes) && /\bmd:(block|table|flex|grid)\b/.test(classes)) return true;
  }
  return false;
}

const classList = (node: ts.JsxElement): string[] => {
  const value = attribute(node.openingElement, 'className')?.initializer;
  return value && ts.isStringLiteral(value) ? value.text.split(/\s+/) : [];
};

/**
 * Some lists swap later than `md`: beside the sidebar a tablet has no room for a wide table. Exactly two
 * children of one element trade places at one width: the stacked rows show below it, the table from it on,
 * never both and never neither. The Wartung lists and a person's own
 * qualifications swap at 48rem of their own width, the time history at `xl`.
 */
const SWAPS = [
  { container: '@container/maintenance', from: '@3xl/maintenance' },
  { container: '@container', from: '@3xl' },
  { container: undefined, from: 'xl' },
];

function swapsWithStackedRows(table: ts.Node): boolean {
  let frame = table.parent;
  while (frame && !(ts.isJsxElement(frame) && classList(frame).includes('hidden'))) frame = frame.parent;
  if (!frame || !ts.isJsxElement(frame) || !ts.isJsxElement(frame.parent)) return false;
  const container = frame.parent;
  const children = container.children.filter(
    (child) => !(ts.isJsxText(child) && child.containsOnlyTriviaWhiteSpaces),
  );
  const [stacked, shown] = children;
  if (children.length !== 2 || shown !== frame || !stacked || !ts.isJsxElement(stacked)) return false;
  // A class that sets `display` or `visibility` by itself, or at another width, breaks the swap.
  const visibility = (node: ts.JsxElement) =>
    classList(node).filter((name) =>
      /(^|:)(hidden|invisible|inline|(inline-)?(block|flex|grid|table)|contents|flow-root)$/.test(name),
    );
  return SWAPS.some(
    (swap) =>
      (!swap.container || classList(container).includes(swap.container)) &&
      visibility(stacked).join(' ') === `${swap.from}:hidden` &&
      visibility(frame).join(' ') === `hidden ${swap.from}:block`,
  );
}

describe('row interaction and mobile-table contracts', () => {
  test('clickable mobile navigation exposes a link to the same destination', () => {
    const violations: string[] = [];
    for (const [file, source] of sources) {
      if (!source.includes('router.push') || !source.includes('ListRow')) continue;
      const syntax = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      function visit(node: ts.Node): void {
        if (ts.isJsxElement(node) && node.openingElement.tagName.getText() === 'ListRow') {
          const click = attribute(node.openingElement, 'onClick');
          const destinations: string[] = [];
          function findDestination(child: ts.Node): void {
            if (
              ts.isCallExpression(child) &&
              child.expression.getText() === 'router.push' &&
              child.arguments[0]
            )
              destinations.push(child.arguments[0].getText());
            ts.forEachChild(child, findDestination);
          }
          if (click) findDestination(click);
          const links: string[] = [];
          function findLink(child: ts.Node): void {
            // `Link`, `a`, or a component that renders the link from its `href`.
            if (isOpening(child)) {
              const href = attribute(child, 'href')?.initializer;
              if (href)
                links.push(ts.isJsxExpression(href) ? (href.expression?.getText() ?? '') : href.getText());
            }
            ts.forEachChild(child, findLink);
          }
          findLink(node);
          for (const destination of destinations)
            if (!links.includes(destination)) violations.push(`${file}: ${destination}`);
        }
        ts.forEachChild(node, visit);
      }
      visit(syntax);
    }
    expect(violations).toEqual([]);
  });

  // Load on intent (docs/technical/performance.md, "Prefetch"): a table row that
  // navigates on click carries no link the router could prefetch, so it warms
  // its destination's shell on the person's intent through `rowIntentPrefetch`
  // (lib/ui/row-intent.ts): the first pointer movement inside the row and
  // keyboard focus. A pointer enter is no intent: a row that moved or appeared
  // under a resting pointer, as the rows below a new job do when its create
  // dialog closes, receives one, and its prefetch competed with the save's
  // route render (job create 501 to 640 ms in the lab).
  test('a clickable table row that navigates warms the same destination on intent', () => {
    expect([...sources].flatMap(([file, source]) => rowPrefetchViolations(file, source))).toEqual([]);
  });

  test('the intent rule refuses a row that warms on pointer enter or without the helper', () => {
    const probe = `<>
      <TableRow onClick={() => router.push(a)} onMouseEnter={() => router.prefetch(a)} onFocus={() => router.prefetch(a)} />
      <TableRow onClick={() => router.push(b)} {...rowIntentPrefetch(() => router.prefetch(c))} />
      <ListRow onClick={() => router.push(d)} onPointerEnter={() => router.prefetch(d)} />
      <TableRow onClick={() => router.push(e)} {...rowIntentPrefetch(() => router.prefetch(e))} />
      <TableRow onClick={f ? () => router.push(f) : undefined} {...(g && rowIntentPrefetch(() => router.prefetch(f)))} />
      <TableRow onClick={h ? () => router.push(h) : undefined} {...(h && rowIntentPrefetch(() => router.prefetch(h)))} />
    </>`;
    expect(rowPrefetchViolations('probe.tsx', probe)).toEqual([
      'probe.tsx: onMouseEnter prefetches on pointer enter',
      'probe.tsx: a does not warm through rowIntentPrefetch',
      'probe.tsx: b does not warm through rowIntentPrefetch',
      'probe.tsx: onPointerEnter prefetches on pointer enter',
      'probe.tsx: f does not warm through rowIntentPrefetch',
    ]);
  });

  test('work list groups keep each visible sort and reserve actions only for the office', () => {
    const visible = DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS;
    for (const hidden of visible) {
      const shown = visible.filter((id) => id !== hidden);
      const columns = auftraegeColumns(shown, false);
      expect(columns.flatMap((column) => column.sort?.map((target) => target.column) ?? []).sort()).toEqual(
        shown.filter((id) => id !== 'mitarbeiter').sort(),
      );
      expect(columns.some((column) => column.action)).toBe(false);
    }
    const archive = auftraegeColumns(visible, true, true);
    expect(archive.map(({ id }) => id).join()).toBe('identity,status,datum,mitarbeiter,progress,actions');
    expect(archive.find((column) => column.id === 'status')?.sort?.map((target) => target.column)).toEqual([
      'prioritaet',
    ]);
  });

  test('detects a skeleton losing hover independently of its live row', () => {
    const rows = rowInteractions('<><ListRow interactive onClick={open} /><SkeletonList /></>');
    expect(rows).toEqual([
      { kind: 'card', skeleton: false, value: 'true' },
      { kind: 'card', skeleton: true, value: 'false' },
    ]);
    expect(rows[0]?.value).not.toBe(rows[1]?.value);
  });

  for (const pair of PAIRS) {
    test(`${pair[0]} matches live and skeleton interaction`, () => {
      const rows = pair.flatMap((file) => rowInteractions(sources.get(file) ?? ''));
      const skeletonRows = rows.filter((row) => row.skeleton);
      expect(skeletonRows.length).toBeGreaterThan(0);
      for (const skeleton of skeletonRows) {
        const liveValues = [
          ...new Set(
            rows.filter((row) => !row.skeleton && row.kind === skeleton.kind).map((row) => row.value),
          ),
        ];
        expect(liveValues, `${pair[0]} ${skeleton.kind}`).toEqual([skeleton.value]);
      }
    });
  }

  for (const [file, placeholderFile] of MAINTENANCE_LISTS) {
    test(`${file} matches live and skeleton interaction, in the table and stacked`, () => {
      const list = sources.get(file) ?? '';
      const skeleton = sources.get(MAINTENANCE_ROWS) ?? '';
      const mismatches = (changed: string) =>
        maintenanceMismatches(changed, sources.get(placeholderFile) ?? '', skeleton);
      expect(skeleton).toContain('<SkeletonRows columns={columns} rows={rows} interactive={interactive} />');
      expect(mismatches(list)).toEqual([]);
      // One rendering that starts to act on a click without its skeleton is found.
      const table = list.replaceAll('<TableRow', '<TableRow interactive');
      expect(mismatches(table)).toEqual(['table']);
      const stacked = list.replaceAll('<ListResultRow', '<ListResultRow link={link}');
      expect(mismatches(stacked)).toEqual(['stacked']);
      expect(mismatches('')).toEqual(['table', 'stacked']);
    });
  }

  test('every product Table is accounted for, including unannotated new tables', () => {
    const accounted = new Set<string>([...PAIRS.flat(), MAINTENANCE_ROWS, ...SYNCHRONOUS_TABLES]);
    const unaccounted: string[] = [];
    const mobileTables: string[] = [];
    for (const [file, source] of sources) {
      const syntax = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const tableNames = new Set(['Table', 'table', 'SkeletonTable']);
      for (const statement of syntax.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
        if (!/\/ui\/(table|skeleton-table)$/.test(statement.moduleSpecifier.text)) continue;
        const bindings = statement.importClause?.namedBindings;
        if (bindings && ts.isNamedImports(bindings))
          for (const binding of bindings.elements) {
            if (['Table', 'SkeletonTable'].includes(binding.propertyName?.text ?? binding.name.text))
              tableNames.add(binding.name.text);
          }
      }
      function visit(node: ts.Node): void {
        if (isOpening(node) && tableNames.has(node.tagName.getText())) {
          if (!accounted.has(file)) unaccounted.push(file);
          if (!desktopOnly(node) && !swapsWithStackedRows(node)) mobileTables.push(file);
        }
        ts.forEachChild(node, visit);
      }
      visit(syntax);
    }
    expect([...new Set(unaccounted)]).toEqual([]);
    expect([...new Set(mobileTables)]).toEqual([]);
  });

  test('a table that swaps at its container needs stacked rows that leave at the same width', () => {
    const swaps = (container: string, stacked: string, table: string): boolean => {
      const source = `<div className="${container}">
        <div className="${stacked}">{rows}</div>
        <div className="${table}"><Table /></div>
      </div>`;
      const syntax = ts.createSourceFile(
        'probe.tsx',
        source,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );
      let result: boolean | undefined;
      const visit = (node: ts.Node): void => {
        if (isOpening(node) && node.tagName.getText() === 'Table') result = swapsWithStackedRows(node);
        ts.forEachChild(node, visit);
      };
      visit(syntax);
      if (result === undefined) throw new Error('The probe holds no table.');
      return result;
    };
    const container = '@container/maintenance';
    const stacked = 'divide-y @3xl/maintenance:hidden';
    const table = 'hidden @3xl/maintenance:block';
    expect(swaps(container, stacked, table)).toBe(true);
    // Both show between the two widths, or neither does.
    expect(swaps(container, stacked, 'hidden @2xl/maintenance:block')).toBe(false);
    expect(swaps(container, 'divide-y @2xl/maintenance:hidden', table)).toBe(false);
    // Both show from the width on, no row shows below it, or the table never shows.
    expect(swaps(container, 'divide-y', table)).toBe(false);
    expect(swaps(container, 'hidden @3xl/maintenance:hidden', table)).toBe(false);
    expect(swaps(container, stacked, 'hidden')).toBe(false);
    // Without its container the width never applies.
    expect(swaps('space-y-3', stacked, table)).toBe(false);
    // The screen's width needs no container, and both sides must still use the same one.
    expect(swaps('', 'divide-y xl:hidden', 'hidden xl:block')).toBe(true);
    expect(swaps('', 'divide-y lg:hidden', 'hidden xl:block')).toBe(false);
    expect(swaps('', 'divide-y', 'hidden xl:block')).toBe(false);
    // An inline display between the two widths would show both sides at once.
    expect(swaps('', 'divide-y xl:hidden', 'hidden md:inline-flex xl:block')).toBe(false);
  });
});
