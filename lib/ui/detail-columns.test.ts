// Rule test: a detail page and its loading skeleton share their columns, and the columns follow the content width.
// check:changed scans {app,components}/**/*.{ts,tsx}
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';

import { DYNAMIC_PHONE_ROUTES } from '@/lib/testing/selection/mobile-route-inventory';

// Columns by content width (werkflow-design, "Density and layout"):
// `DetailColumns` (components/shared/detail-columns.tsx) owns the `detail`
// size container and every column layout. The job and project skeletons once
// switched to two columns at a screen width where their pages stayed at one,
// so the layout jumped while the page loaded, and the service case and
// equipment details sized their columns by the screen (UI audit of
// 2026-10-15). A detail page and the skeleton its route shows name the same
// layouts in the same order.

const root = resolve(import.meta.dir, '../..');
const HOME = 'components/shared/detail-columns.tsx';

const RECORDS = ['components/shared/record-page.tsx', 'components/shared/record-page-frame.tsx'];
const RECORD_TAGS = ['RecordPage', 'RecordPageFrame'];

type DetailPage = {
  route: (typeof DYNAMIC_PHONE_ROUTES)[number];
  /** The components that render the route's columns, one per page variant. */
  pages: readonly string[];
  /** The file that renders the route's skeleton. */
  skeleton: string;
};

const DETAIL_PAGES: readonly DetailPage[] = [
  {
    route: '/rechnungen/buchhaltung/[monat]',
    pages: ['components/rechnungen/month-record.tsx'],
    skeleton: 'components/rechnungen/month-skeleton.tsx',
  },
  {
    route: '/auftraege/[jobNumber]',
    pages: ['components/auftraege/job-detail/job-record.tsx'],
    skeleton: 'components/auftraege/job-detail/job-record-loading.tsx',
  },
  {
    route: '/auftraege/projekt/[projectNumber]/[jobNumber]',
    pages: ['components/auftraege/job-detail/job-record.tsx'],
    skeleton: 'components/auftraege/job-detail/job-record-loading.tsx',
  },
  {
    route: '/auftraege/projekt/[projectNumber]',
    pages: ['components/auftraege/project-detail/project-record.tsx'],
    skeleton: 'components/auftraege/project-detail/project-record-loading.tsx',
  },
  {
    route: '/auftraege/[jobNumber]/uebergabe',
    pages: ['components/auftraege/handover/work-handover-review.tsx'],
    skeleton: 'components/loading-states/work-handover-page-skeleton.tsx',
  },
  {
    route: '/auftraege/projekt/[projectNumber]/uebergabe',
    pages: ['components/auftraege/handover/work-handover-review.tsx'],
    skeleton: 'components/loading-states/work-handover-page-skeleton.tsx',
  },
  {
    route: '/auftraege/projekt/[projectNumber]/[jobNumber]/uebergabe',
    pages: ['components/auftraege/handover/work-handover-review.tsx'],
    skeleton: 'components/loading-states/work-handover-page-skeleton.tsx',
  },
  {
    route: '/auftraege/uebergaben/[targetType]/[targetId]',
    pages: ['components/auftraege/handover/work-handover-review.tsx'],
    skeleton: 'components/loading-states/work-handover-page-skeleton.tsx',
  },
  {
    route: '/auftraege/abrechnung/[targetType]/[targetId]',
    pages: ['components/auftraege/billing/billing-review-content.tsx'],
    skeleton: 'components/loading-states/billing-review-skeleton.tsx',
  },
  {
    route: '/kunden/[clientId]',
    pages: ['components/kunden/kunden-detail-content.tsx'],
    skeleton: 'components/loading-states/kunden-detail-page-skeleton.tsx',
  },
  {
    // A member with a login opens the member detail; a record without one the
    // personnel record. The role is known only once the data resolves, so the
    // skeleton mirrors the member detail, the page most people open.
    route: '/mitarbeiter/[userId]',
    pages: ['components/mitarbeiter/mitarbeiter-detail-content.tsx'],
    skeleton: 'app/(app)/mitarbeiter/[userId]/loading.tsx',
  },
  {
    route: '/automationen/[caseId]',
    pages: ['components/automationen/case-content.tsx'],
    skeleton: 'components/automationen/case-skeleton.tsx',
  },
  {
    route: '/anfragen/[requestId]',
    pages: ['components/anfragen/request-detail-content.tsx'],
    skeleton: 'app/(app)/anfragen/[requestId]/loading.tsx',
  },
  {
    route: '/service/faelle/[caseNumber]',
    pages: ['components/service/service-case-detail-content.tsx'],
    skeleton: 'components/loading-states/service-case-detail-skeleton.tsx',
  },
  {
    route: '/service/anlagen/[equipmentNumber]',
    pages: ['components/service/equipment-detail-content.tsx'],
    skeleton: 'components/loading-states/equipment-detail-skeleton.tsx',
  },
  {
    route: '/service/wartung/vertraege/[coverageNumber]',
    pages: ['components/service/maintenance-contract-detail.tsx'],
    skeleton: 'components/loading-states/maintenance-contract-skeleton.tsx',
  },
  {
    route: '/rechnungen/eingang/[supplierInvoiceId]',
    pages: ['components/rechnungen/incoming/record.tsx'],
    skeleton: 'components/rechnungen/incoming/record-skeleton.tsx',
  },
  {
    // The status is known only once the invoice is read, so the skeleton mirrors an issued one. A draft's
    // form is one column (invoice-draft.tsx).
    route: '/rechnungen/[invoiceId]',
    pages: ['components/rechnungen/invoice-record.tsx'],
    skeleton: 'components/rechnungen/invoices-skeleton.tsx',
  },
  {
    route: '/zeiterfassung/perioden/[periodId]',
    pages: ['components/zeiterfassung/time-period-record.tsx'],
    skeleton: 'components/zeiterfassung/time-period-record-frame.tsx',
  },
  {
    route: '/inventar/bestellungen/[orderId]',
    pages: [
      'components/inventar/order-detail-view.tsx',
      'app/(app)/inventar/bestellungen/[orderId]/page.tsx',
    ],
    skeleton: 'components/loading-states/purchase-order-page-skeleton.tsx',
  },
  {
    route: '/inventar/zaehlung/[countId]',
    pages: ['components/inventar/stock-count-record.tsx', 'app/(app)/inventar/zaehlung/[countId]/page.tsx'],
    skeleton: 'components/loading-states/stock-count-page-skeleton.tsx',
  },
  {
    route: '/inventar/warenkoerbe/[basketId]',
    pages: [
      'components/inventar/ids-basket-record.tsx',
      'app/(app)/inventar/warenkoerbe/[basketId]/page.tsx',
    ],
    skeleton: 'components/loading-states/ids-basket-page-skeleton.tsx',
  },
];

/** Detail pages outside the app shell, which the phone route inventory of the shell does not hold. */
const OUTSIDE_SHELL_DETAIL_PAGES: readonly (Omit<DetailPage, 'route'> & { route: string })[] = [
  {
    route: '/support/meldungen/[reportId]',
    pages: ['components/support/support-report-detail.tsx'],
    skeleton: 'components/loading-states/support-report-skeleton.tsx',
  },
];
const FIELD_RECORD = 'components/shared/field-record-frame.tsx';
const ALL_DETAIL_PAGES = [
  ...DETAIL_PAGES,
  ...OUTSIDE_SHELL_DETAIL_PAGES,
  // Both job routes show the office this light frame until the code of its page has arrived.
  {
    pages: ['components/auftraege/job-detail/job-record.tsx'],
    skeleton: 'components/shared/record-loading-frame.tsx',
  },
  // Temporary layout check for the two remaining halves templates. Neither route
  // serves JobDetailContent to employees. Retire this pair with the field layout.
  {
    pages: ['components/auftraege/job-detail/job-detail-content.tsx'],
    skeleton: 'app/(app)/auftraege/[jobNumber]/loading.tsx',
  },
  // The assigned employee's project page. The office record above has its own loading view.
  {
    pages: ['components/auftraege/project-detail/project-detail-content.tsx'],
    skeleton: 'app/(app)/auftraege/projekt/[projectNumber]/(page)/loading.tsx',
  },
  {
    pages: [FIELD_RECORD],
    skeleton: 'components/auftraege/work-pack/field-job-loading.tsx',
  },
  {
    // It shares the invoice's route. The list and the release queue know which invoice waits.
    pages: ['components/rechnungen/invoice-waiting.tsx'],
    skeleton: 'components/rechnungen/invoice-waiting-skeleton.tsx',
  },
];

// The static time overviews use the same frame for their page and loading state.
const TIME_OVERVIEWS = [
  'components/zeiterfassung/zeiterfassung-dashboard-layout.tsx',
  'components/zeiterfassung/time-list-frame.tsx',
  'components/zeiterfassung/entry-history-skeleton.tsx',
];

/** Pages that render columns but share a route whose skeleton mirrors another variant, with the reason. */
const VARIANT_PAGES: Readonly<Record<string, string>> = {
  'components/mitarbeiter/personnel-record-detail-content.tsx':
    'the record without a login at /mitarbeiter/[userId]; the skeleton mirrors the member detail',
};

/** Detail routes without page columns, with the reason. */
const SINGLE_COLUMN_DETAILS: Readonly<Partial<Record<(typeof DYNAMIC_PHONE_ROUTES)[number], string>>> = {
  '/angebote/[offerId]': 'the offer header is one card of facts until its positions come',
};

/** The `DetailColumns` layouts a source renders, in order. */
function layoutsOf(source: string): string[] {
  if (source.includes('<RecordPage')) {
    const available = RECORDS.flatMap((file) => columnsOf(read(file)));
    const layouts: string[] = [];
    const tree = ts.createSourceFile('record.tsx', source, ts.ScriptTarget.Latest, true);
    function visit(node: ts.Node) {
      if (
        (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) &&
        RECORD_TAGS.includes(node.tagName.getText())
      ) {
        let layout: string | undefined = 'record';
        for (const prop of node.attributes.properties) {
          if (ts.isJsxSpreadAttribute(prop)) layout = undefined;
          else if (prop.name.getText() === 'variant')
            layout =
              prop.initializer && ts.isStringLiteral(prop.initializer) ? prop.initializer.text : undefined;
        }
        if (!layout || !available.includes(layout))
          throw new Error(
            'Declare the RecordPage variant as a literal after spread props to pair its skeleton.',
          );
        layouts.push(layout);
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
    return layouts;
  }
  return columnsOf(source);
}

function columnsOf(source: string): string[] {
  if (source.includes('detailGridClass(') && !source.includes('className={DETAIL_CONTAINER}'))
    throw new Error('The grid needs the detail size container.');
  return [...source.matchAll(/<DetailColumns\s+layout="([a-z-]+)"|detailGridClass\('([a-z-]+)'\)/g)].map(
    (match) => match[1] ?? match[2] ?? '',
  );
}

function read(file: string): string {
  return readFileSync(resolve(root, file), 'utf8');
}

function sourceFiles(): string[] {
  return ['app', 'components'].flatMap((directory) =>
    readdirSync(resolve(root, directory), { recursive: true, encoding: 'utf8' })
      .map((name) => `${directory}/${name.replaceAll('\\', '/')}`)
      .filter((file) => /\.tsx?$/.test(file)),
  );
}

test('every detail route of the inventory has its columns paired or a reason for one column', () => {
  const paired = DETAIL_PAGES.map((entry) => entry.route);
  const single = Object.keys(SINGLE_COLUMN_DETAILS);
  expect(paired.filter((route) => single.includes(route))).toEqual([]);
  expect([...paired, ...single].toSorted()).toEqual([...DYNAMIC_PHONE_ROUTES].toSorted());
});

test('a detail page and its skeleton name the same column layouts', () => {
  for (const entry of ALL_DETAIL_PAGES) {
    const skeleton = layoutsOf(read(entry.skeleton));
    expect(skeleton.length, `${entry.skeleton} renders DetailColumns`).toBeGreaterThan(0);
    for (const page of entry.pages)
      expect(layoutsOf(read(page)), `${page} against ${entry.skeleton}`).toEqual(skeleton);
  }
});

test('time overviews keep the main column and its aside in their shared frame', () => {
  for (const frame of TIME_OVERVIEWS) expect(layoutsOf(read(frame)), frame).toEqual(['main-and-aside']);
});

test('every file that renders DetailColumns is a paired page, its skeleton or a named variant', () => {
  const known = new Set([
    HOME,
    ...RECORDS,
    ...ALL_DETAIL_PAGES.flatMap((entry) => [...entry.pages, entry.skeleton]),
    ...TIME_OVERVIEWS,
    ...Object.keys(VARIANT_PAGES),
  ]);
  const unpaired = sourceFiles().filter(
    (file) => !known.has(file) && /<DetailColumns|detailGridClass\(/.test(read(file)),
  );
  expect(unpaired).toEqual([]);
  for (const file of Object.keys(VARIANT_PAGES))
    expect(layoutsOf(read(file)).length, file).toBeGreaterThan(0);
});

test('the detail container and the screen-width page columns have no other home', () => {
  const offenders = sourceFiles()
    .filter((file) => file !== HOME)
    .filter((file) => read(file).includes('@container/detail'));
  expect(offenders).toEqual([]);
  for (const file of [
    ...ALL_DETAIL_PAGES.flatMap((entry) => [...entry.pages, entry.skeleton]),
    ...TIME_OVERVIEWS,
    ...Object.keys(VARIANT_PAGES),
  ])
    expect(read(file), file).not.toMatch(/(^|[\s"'`])(md|lg|xl|2xl):grid-cols-/);
});

test('probe: a skeleton with another layout or none is told apart', () => {
  expect(layoutsOf('<DetailColumns layout="halves"><div /></DetailColumns>')).toEqual(['halves']);
  expect(layoutsOf('<div className="grid lg:grid-cols-[1fr_1fr]" />')).toEqual([]);
  expect(layoutsOf('<DetailColumns layout="halves" />')).not.toEqual(
    layoutsOf('<DetailColumns layout="pair" />'),
  );
});

test('a loading boundary cannot silently fall back to the original record columns', () => {
  expect(layoutsOf('<RecordPage variant="standard" />')).toEqual(['standard']);
  expect(layoutsOf('<RecordPageFrame variant="standard" />')).toEqual(['standard']);
  expect(layoutsOf('<RecordPage />')).toEqual(['record']);
  expect(() => layoutsOf('<RecordPage {...standard} />')).toThrow('Declare the RecordPage variant');
  expect(layoutsOf('<RecordPage {...props} variant="standard" />')).toEqual(['standard']);
});

test('the first screen of the visit uses the live field tracks in their size container', () => {
  expect(
    layoutsOf(`<div className={DETAIL_CONTAINER}><div className={detailGridClass('field')} /></div>`),
  ).toEqual(['field']);
  expect(() => layoutsOf(`<div className={detailGridClass('field')} />`)).toThrow('size container');
});
