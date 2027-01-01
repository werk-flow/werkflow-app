import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { jobSideParts } from '@/components/auftraege/job-detail/job-detail-columns';
import { JobRouteRetry } from '@/components/auftraege/job-detail/job-route-retry';
import { useJobReads, type JobServerReads } from '@/components/auftraege/job-detail/use-job-reads';
import { BannerProvider } from '@/components/ui/banner';
import type { InventoryLocation, JobMaterialLine } from '@/lib/inventory/types';
import { inertRouter } from '@/lib/testing/inert-router';
import { job } from '../../tests/ui-contracts/example-job';

const stockedPlace: InventoryLocation = {
  id: 'location',
  parentLocationId: null,
  name: 'Hauptlager',
  description: null,
  locationType: 'storage',
  sortOrder: 0,
  isActive: true,
};

const reservedLine: JobMaterialLine = {
  id: 'line',
  jobId: job.id,
  projectId: null,
  itemId: 'item',
  itemName: 'Kupferrohr',
  itemType: 'material',
  unit: 'm',
  categoryName: null,
  preferredLocationId: 'location',
  preferredLocationName: 'Hauptlager',
  plannedQuantity: 2,
  takenQuantity: 0,
  usedQuantity: 0,
  returnedQuantity: 0,
  billableQuantity: 2,
  isBillable: true,
  isUnplanned: false,
  status: 'planned',
  notes: null,
  availableQuantity: 5,
  reservations: [{ locationId: 'location', quantity: 2 }],
  reservationShortened: false,
  stockByPlace: [{ locationId: stockedPlace.id, onHand: 7, reservedByOthers: 0 }],
};

function Material({ reads }: { reads: JobServerReads }): ReactNode {
  return jobSideParts({
    record: true,
    liveJob: job,
    projectInfo: null,
    isAdminOrManager: true,
    reads: useJobReads(reads, job.id),
    setShowProjectDialog: () => {},
    workLeadSection: null,
  }).stock;
}

function renderMaterial(failed: Partial<JobServerReads>) {
  const reads: JobServerReads = {
    instructionItems: [],
    initialArtifacts: [],
    documents: [],
    materialLines: [reservedLine],
    inventoryItems: [],
    inventoryLocations: [stockedPlace],
    members: [],
    ...failed,
  };
  return renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <BannerProvider>
        <JobRouteRetry>
          <Material reads={reads} />
        </JobRouteRetry>
      </BannerProvider>
    </AppRouterContext.Provider>,
  );
}

test('office job keeps the Material heading and offers only retry when materialLines fail', () => {
  const html = renderMaterial({ materialLines: null });
  expect(html).toMatch(
    /<section[^>]*aria-label="Material"[^>]*>.*<h2[^>]*>Material<\/h2>.*role="alert".*<\/section>/,
  );
  expect(html).toContain('>Material konnte nicht geladen werden<');
  expect(html).toContain('Du kannst den Auftrag weiter ansehen.');
  expect(html.replace(/<[^>]+>/g, '')).not.toMatch(/\d|Noch kein Material/);
  expect(html.match(/<button\b/g)).toHaveLength(1);
  expect(html).toMatch(/<button[^>]*>.*Erneut versuchen<\/button>/);
});

for (const missing of ['inventoryItems', 'inventoryLocations'] as const) {
  test(`office job keeps its material and its actions when only the picker's ${missing} fail`, () => {
    const html = renderMaterial({ [missing]: null });
    expect(html).toContain('Kupferrohr');
    expect(html).not.toMatch(/role="alert"|konnten? nicht geladen werden|Erneut versuchen|data-stale/);
    // An unread place is unknown, not archived.
    expect(html).not.toContain('Archiviertes Lager');
    expect(html).toMatch(/<button(?![^>]*\sdisabled="")[^>]*>(?:(?!<\/button>).)*Material planen/);
    // The row's next booking is an icon button, so its label carries the name.
    expect(html).toMatch(/<button(?![^>]*\sdisabled="")[^>]*\saria-label="Entnahme buchen"/);
  });
}

test('office job calls no Lager archived and hides no take while only an older Lager list is known', () => {
  const others = { inventoryLocations: [{ ...stockedPlace, id: 'older', name: 'Altes Lager' }] };
  const known = renderMaterial(others);
  expect(known).toContain('Archiviertes Lager');
  expect(known).not.toContain('aria-label="Entnahme buchen"');

  const unknown = renderMaterial({ ...others, inventoryItems: null });
  expect(unknown).not.toContain('Archiviertes Lager');
  expect(unknown).toMatch(/Reserviert: 2 m/);
  expect(unknown).toMatch(/<button(?![^>]*\sdisabled="")[^>]*\saria-label="Entnahme buchen"/);
});
