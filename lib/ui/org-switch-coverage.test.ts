// Rule test: every top-level page area of the app shell has its organization-switch skeleton.
// check:changed scans app/(app)/*/{page,layout}.tsx app/(app)/service/(lists)/layout.tsx components/sidebar/org-switch-overlay.tsx components/angebote/angebote-nav.tsx
import { expect, test } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { SERVICE_NAV_ITEMS } from '@/components/service/service-navigation';
import { resolve } from 'node:path';

// While the organization switches, the shell hides the page and shows the
// area's skeleton from components/sidebar/org-switch-overlay.tsx; an area
// without one showed an empty content region (found for /meldungen in the
// review of werk-flow/werkflow-planning#334).
const appRoot = resolve(import.meta.dir, '../../app/(app)');
const overlaySource = readFileSync(
  resolve(import.meta.dir, '../../components/sidebar/org-switch-overlay.tsx'),
  'utf8',
);

test('every top-level page area has an organization-switch skeleton', () => {
  const areas = readdirSync(appRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('(') && !entry.name.startsWith('['))
    .filter(
      (entry) =>
        existsSync(resolve(appRoot, entry.name, 'page.tsx')) ||
        existsSync(resolve(appRoot, entry.name, '(page)/page.tsx')) ||
        existsSync(resolve(appRoot, entry.name, 'layout.tsx')),
    )
    .map((entry) => `/${entry.name}`);
  expect(areas).toContain('/meldungen');
  const registered = (area: string): boolean => new RegExp(`\\[\\s*'${area}'`).test(overlaySource);
  expect(areas.filter((area) => !registered(area))).toEqual([]);
});

test('the Angebote switch skeletons derive their tabs from the area navigation', () => {
  const nav = readFileSync(resolve(import.meta.dir, '../../components/angebote/angebote-nav.tsx'), 'utf8');
  expect(nav).toContain('items={ANGEBOTE_NAV_ITEMS}');
  expect(overlaySource).toContain("inArea('Angebote', ANGEBOTE_NAV_ITEMS.length)");
  expect(overlaySource).toContain(
    '<PageSkeleton nav={<TabStripSkeleton count={ANGEBOTE_NAV_ITEMS.length} />} />',
  );
  for (const list of ['Offers', 'Leistungen', 'Package', 'TextBlock']) {
    expect(overlaySource).toContain(`angebotePage(m.${list}PageSkeleton)`);
  }
});

test('the open items switch loads its own skeleton before the invoice list can match', () => {
  const items = overlaySource.indexOf("'/rechnungen/offene-posten'");
  const invoices = overlaySource.indexOf("'/rechnungen'");
  expect(items).toBeGreaterThanOrEqual(0);
  expect(items).toBeLessThan(invoices);
  expect(overlaySource.slice(items, invoices)).toContain('page(m.OpenItemsPageSkeleton)');
});

test('the accounting months switch loads its own skeleton before the invoice list can match', () => {
  const months = overlaySource.indexOf("'/rechnungen/buchhaltung'");
  const invoices = overlaySource.indexOf("'/rechnungen'");
  expect(months).toBeGreaterThanOrEqual(0);
  expect(months).toBeLessThan(invoices);
  expect(overlaySource.slice(months, invoices)).toContain('page(m.AccountingMonthsPageSkeleton)');
});

test('each Service switch skeleton draws the four links of the layout navigation, before and after it loads', () => {
  const layout = readFileSync(resolve(appRoot, 'service/(lists)/layout.tsx'), 'utf8');
  expect(layout).toContain('items={SERVICE_NAV_ITEMS}');
  expect(SERVICE_NAV_ITEMS.map(({ label }) => label)).toEqual([
    'Servicefälle',
    'Anlagen & Geräte',
    'Wartung',
    'Bereitschaft',
  ]);
  expect(overlaySource).toContain("inArea('Service', SERVICE_NAV_ITEMS.length, Content)");
  for (const [prefix, placeholder] of [
    ['/service/bereitschaft', 'ServiceListSwitchPlaceholder'],
    ['/service/wartung', 'service()'],
    ['/service/anlagen', 'ServiceListSwitchPlaceholder'],
    ['/service', 'ServiceListSwitchPlaceholder'],
  ]) {
    expect(overlaySource).toContain(`'${prefix}',\n    ${placeholder},`);
  }
  expect(overlaySource).toContain('<TabStripSkeleton count={SERVICE_NAV_ITEMS.length} />');
  expect(overlaySource).toContain('service(m.MaintenancePageSkeleton)');
  expect(overlaySource).toContain('page(m.OnCallWeekSwitchSkeleton)');
  expect(overlaySource).toContain('page(m.EquipmentSwitchSkeleton)');
  expect(overlaySource).toContain('page(m.ServiceCasesSwitchSkeleton)');
});
