import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { jobSideParts } from '@/components/auftraege/job-detail/job-detail-columns';
import { inertRouter } from '@/lib/testing/inert-router';
import { job } from '../../tests/ui-contracts/edit-job-boundaries';

for (const missing of ['materialLines', 'inventoryItems', 'inventoryLocations'] as const) {
  test(`office job keeps the Material heading and offers only retry when ${missing} fail`, () => {
    const { stock } = jobSideParts({
      record: true,
      liveJob: job,
      projectInfo: null,
      isAdminOrManager: true,
      materialLines: [],
      inventoryItems: [],
      inventoryLocations: [],
      [missing]: null,
      documents: [],
      isLoadingTime: false,
      isTimeStale: false,
      retryTime: async () => {},
      timeSummary: null,
      setShowProjectDialog: () => {},
      workLeadSection: null,
    });
    const html = renderToStaticMarkup(
      <AppRouterContext.Provider value={inertRouter}>{stock}</AppRouterContext.Provider>,
    );
    expect(html).toMatch(
      /<section[^>]*aria-label="Material"[^>]*>.*<h2[^>]*>Material<\/h2>.*role="alert".*<\/section>/,
    );
    expect(html).toContain('>Material konnte nicht geladen werden<');
    expect(html).toContain('Du kannst den Auftrag weiter ansehen.');
    expect(html.replace(/<[^>]+>/g, '')).not.toMatch(/\d|Noch kein Material/);
    expect(html.match(/<button\b/g)).toHaveLength(1);
    expect(html).toMatch(/<button[^>]*>.*Erneut versuchen<\/button>/);
  });
}
