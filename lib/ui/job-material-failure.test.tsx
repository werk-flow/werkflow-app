import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { jobSideParts } from '@/components/auftraege/job-detail/job-detail-columns';
import { inertRouter } from '@/lib/testing/inert-router';
import { job } from '../../tests/ui-contracts/edit-job-boundaries';

for (const missing of ['materialLines', 'inventoryItems', 'inventoryLocations'] as const) {
  test(`office material keeps its heading and only retry when the first ${missing} read fails`, () => {
    const { stock } = jobSideParts({
      liveJob: job,
      projectInfo: null,
      record: true,
      isAdminOrManager: true,
      documents: [],
      materialLines: [],
      inventoryItems: [],
      inventoryLocations: [],
      [missing]: null,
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
    expect(html).toMatch(/<h2[^>]*>Material<\/h2>.*role="alert"/);
    expect(html.match(/<button\b/g)).toHaveLength(1);
    expect(html).toContain('Erneut versuchen');
    expect(html.replace(/<[^>]+>/g, '')).not.toMatch(/\d/);
  });
}
