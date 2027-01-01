import { useLayoutEffect, useState } from 'react';
import { WorkTemplatesContent } from '@/components/arbeitsvorlagen/work-templates-content';
import { TEMPLATE_PRIMARY, TemplateSummary } from '@/components/arbeitsvorlagen/template-list-frame';
import { WorkAreaNav } from '@/components/auftraege/work-area-nav';
import { WorkTemplatesContentSkeleton } from '@/components/loading-states/work-templates-page-skeleton';
import { ListPage } from '@/components/shared/list-page';
import { PageHeaderSlotProvider } from '@/components/shared/page-action';
import { BannerProvider } from '@/components/ui/banner';
import type { WorkTemplateDetail, WorkTemplateSummary } from '@/lib/work-templates/types';
import { ContractPathname } from './service-boundaries';

const published: WorkTemplateSummary = {
  id: 'job',
  name: 'Wartung',
  targetType: 'job',
  archivedAt: null,
  status: 'published',
  description: null,
  versionNumber: 2,
  updatedAt: '2026-12-01',
  draftVersionId: null,
  currentPublishedVersionId: 'v2',
};
/** The archived template as the detail read returns it, with its published version. */
const archivedDetail: WorkTemplateDetail = {
  ...published,
  archivedAt: '2026-12-03',
  draft: {
    name: published.name,
    description: null,
    items: [],
    evidence: [],
    dependencies: [],
    materials: [],
    capabilities: [],
  },
  history: [],
};
const templates: WorkTemplateSummary[] = [
  published,
  {
    ...published,
    id: 'project',
    name: 'Ausbau',
    targetType: 'project',
    description: 'Räume prüfen',
    status: 'draft',
    draftVersionId: 'v3',
  },
  { ...published, id: 'archive', name: 'Altbau', archivedAt: '2026-12-02' },
];

declare global {
  interface Window {
    showTemplateRows: (failed?: boolean) => void;
    templateFailure?: boolean;
    templateArchived?: boolean;
    templateReads: number;
    templateOpens: string[];
    /** The detail read answers with the archived template; otherwise it fails. */
    templateDetailAnswers?: boolean;
    templateArchives: [string, boolean][];
  }
}

export function WorkTemplatesFixture() {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  useLayoutEffect(() => {
    window.showTemplateRows = (failed) => setState(failed ? 'failed' : 'ready');
  }, []);
  return (
    <ContractPathname value="/arbeitsvorlagen">
      <BannerProvider>
        <main className="h-dvh">
          <PageHeaderSlotProvider>
            <ListPage
              title="Arbeitsvorlagen"
              nav={<WorkAreaNav />}
              summary={<TemplateSummary />}
              primary={{ kind: 'create', ...TEMPLATE_PRIMARY }}
            >
              {state === 'loading' ? (
                <WorkTemplatesContentSkeleton />
              ) : (
                <WorkTemplatesContent
                  read={
                    state === 'failed'
                      ? null
                      : { initialTemplates: templates, inventoryLocations: [], capabilities: [] }
                  }
                />
              )}
            </ListPage>
          </PageHeaderSlotProvider>
        </main>
      </BannerProvider>
    </ContractPathname>
  );
}

window.templateReads = 0;
window.templateOpens = [];
window.templateArchives = [];
export async function readInBackground(kind: string, input: { templateId: string }) {
  if (kind === 'work-template-detail') {
    window.templateOpens.push(input.templateId);
    if (!window.templateDetailAnswers) return { success: false };
    return { success: true, data: archivedDetail };
  }
  window.templateReads++;
  if (window.templateFailure) return { success: false };
  const data = window.templateArchived
    ? templates.map((row) => (row.id === 'job' ? { ...row, archivedAt: '2026-12-03' } : row))
    : templates;
  return { success: true, data };
}
export async function setWorkTemplateArchived(id: string, archived: boolean) {
  window.templateArchives.push([id, archived]);
  return { success: false };
}
export async function createWorkTemplate() {
  return { success: false };
}
// The editor's writes that no contract submits.
export async function saveWorkTemplateDraft() {
  return { success: false };
}
export async function publishWorkTemplate() {
  return { success: false };
}
export async function createNextWorkTemplateDraft() {
  return { success: false };
}
export async function upsertInventoryItem() {
  return { success: false };
}
export async function createCapability() {
  return { success: false };
}
