import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { JobMaterialsSection } from '@/components/inventar/job-materials-section';
import { BannerProvider } from '@/components/ui/banner';
import { inertRouter } from '@/lib/testing/inert-router';

const section = (target: { jobId: string } | { projectId: string }, workCancelled?: boolean) =>
  renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <BannerProvider>
        <JobMaterialsSection
          {...target}
          initialLines={[]}
          inventoryItems={[]}
          locations={[]}
          isAdminOrManager
          {...(workCancelled === undefined ? {} : { workCancelled })}
        />
      </BannerProvider>
    </AppRouterContext.Provider>,
  );

test('cancelled work offers no shop: its material section hides „Im Shop bestellen“', () => {
  expect(section({ jobId: '00000000-0000-4000-8000-000000000001' })).toContain('Im Shop bestellen');
  expect(section({ projectId: '00000000-0000-4000-8000-000000000002' })).toContain('Im Shop bestellen');
  expect(section({ jobId: '00000000-0000-4000-8000-000000000001' }, true)).not.toContain('Im Shop bestellen');
  expect(section({ projectId: '00000000-0000-4000-8000-000000000002' }, true)).not.toContain(
    'Im Shop bestellen',
  );
});
