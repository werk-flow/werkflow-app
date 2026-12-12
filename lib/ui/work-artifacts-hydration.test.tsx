import { expect, test } from 'bun:test';
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { WorkArtifactsSection } from '@/components/auftraege/artifacts/work-artifacts-section';

test('„Neu“ in the Arbeitsnachweise takes no click before React owns it, so none is lost', () => {
  const html = renderToStaticMarkup(
    <SearchParamsContext.Provider value={new URLSearchParams()}>
      <WorkArtifactsSection
        targetType="job"
        targetId="00000000-0000-4000-8000-000000000001"
        initialArtifacts={[]}
        isManager
        canApprove
        currentUserId="00000000-0000-4000-8000-000000000002"
        documents={[]}
      />
    </SearchParamsContext.Provider>,
  );
  const newButton = /<button[^>]*>(?:(?!<\/button>)[\s\S])*Neu<\/button>/.exec(html)?.[0];
  expect(newButton).toBeDefined();
  expect(newButton).toContain('disabled=""');
});
