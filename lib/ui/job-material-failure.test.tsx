import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { jobSideParts } from '@/components/auftraege/job-detail/job-detail-columns';
import { BannerProvider } from '@/components/ui/banner';
import type { JobMaterialLine } from '@/lib/inventory/types';
import { inertRouter } from '@/lib/testing/inert-router';
import { job } from '../../tests/ui-contracts/edit-job-boundaries';

const line: JobMaterialLine = {
  id: 'line',
  jobId: job.id,
  projectId: null,
  itemId: 'pipe',
  itemName: 'Kupferrohr',
  itemType: 'material',
  unit: 'm',
  categoryName: null,
  preferredLocationId: null,
  preferredLocationName: null,
  plannedQuantity: 6,
  takenQuantity: 0,
  usedQuantity: 0,
  returnedQuantity: 0,
  billableQuantity: 0,
  isBillable: true,
  isUnplanned: false,
  status: 'planned',
  notes: null,
  availableQuantity: 8,
  reservations: [],
  reservationShortened: false,
  stockByPlace: [],
};

type StockReads = Pick<
  Parameters<typeof jobSideParts>[0],
  'materialLines' | 'inventoryItems' | 'inventoryLocations'
>;

function renderStock(reads: Partial<StockReads>) {
  const { stock } = jobSideParts({
    liveJob: job,
    projectInfo: null,
    isAdminOrManager: true,
    documents: [],
    materialLines: [],
    inventoryItems: [],
    inventoryLocations: [],
    ...reads,
    isLoadingTime: false,
    isTimeStale: false,
    retryTime: async () => {},
    timeSummary: null,
    setShowProjectDialog: () => {},
    workLeadSection: null,
  });
  return renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <BannerProvider>{stock}</BannerProvider>
    </AppRouterContext.Provider>,
  );
}

function expectMaterialFailure(html: string) {
  expect(html).toMatch(/<h2[^>]*>Material<\/h2>.*role="alert"/);
  expect(html).toContain('Material konnte nicht geladen werden');
  expect(html).toContain('Du kannst den Auftrag weiter ansehen, aber hier gerade kein Material planen.');
  expect(html.match(/<button\b/g)).toHaveLength(1);
  expect(html).toContain('Erneut versuchen');
}

for (const missing of ['materialLines', 'inventoryItems', 'inventoryLocations'] as const) {
  test(`office material keeps its heading and only retry when the first ${missing} read fails`, () => {
    const html = renderStock({ [missing]: null });
    expectMaterialFailure(html);
    expect(html.replace(/<[^>]+>/g, '')).not.toMatch(/\d/);
  });
}

test('failed inventory options keep the known job line count and hide rows until recovery', () => {
  const materialLines = [line];
  const failed = renderStock({ materialLines, inventoryItems: null, inventoryLocations: null });
  expectMaterialFailure(failed);
  expect(failed.replace(/<[^>]+>/g, ' ')).toMatch(/Material\s+1\s+Material konnte/);
  expect(failed).not.toContain(line.itemName);

  const recovered = renderStock({ materialLines });
  expect(recovered).toContain(line.itemName);
  expect(recovered).not.toContain('role="alert"');
  expect(recovered).not.toContain('Erneut versuchen');
});
