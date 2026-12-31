import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { WorkArtifactsSection } from '@/components/auftraege/artifacts/work-artifacts-section';
import { inertRouter } from '@/lib/testing/inert-router';

test('„Neu“ in the Arbeitsnachweise takes no click before React owns it, so none is lost', () => {
  const html = renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <SearchParamsContext.Provider value={new URLSearchParams()}>
        <WorkArtifactsSection
          targetType="job"
          targetId="00000000-0000-4000-8000-000000000001"
          initialArtifacts={[]}
          isManager
          currentUserId="00000000-0000-4000-8000-000000000002"
          documents={[]}
        />
      </SearchParamsContext.Provider>
    </AppRouterContext.Provider>,
  );
  const newButton = /<button[^>]*>(?:(?!<\/button>)[\s\S])*Neu<\/button>/.exec(html)?.[0];
  expect(newButton).toBeDefined();
  expect(newButton).toContain('disabled=""');
});
