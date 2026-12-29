import { buildJobDraft, buildProjectDraft } from '@/components/auftraege/list/auftraege-list-drafts';
import { UnifiedAuftraegeMobileCards } from '@/components/auftraege/list/unified-auftraege-mobile-cards';
import { ClientsTable } from '@/components/kunden/clients-table';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import type { UnifiedListEntry } from '@/lib/jobs/unified-list';
import { customerContractRow } from './customer-boundaries';

/** Stands in for a job's or project's row menu, whose dialogs are outside this contract. */
function RowMenu() {
  return <Button variant="ghost" size="icon" label="Aktionen öffnen" />;
}
export { RowMenu as JobActionsMenu, RowMenu as ProjectActionsMenu };

/** Stands in for loading the office's job page ahead, which no list contract opens. */
export function downloadJobDetailContent() {
  return undefined;
}

const TITLE = 'Heizung austauschen im Mehrfamilienhaus an der Gartenstraße, Obergeschoss links';
const job = buildJobDraft('record', { title: TITLE, clientId: 'client', plannedDate: '2026-10-05' });
const project = buildProjectDraft('record', { name: TITLE, clientId: 'client' });
const none = new Set<string>();
const record = new Set(['record']);
const noop = () => undefined;

function WorkRow({ entry, state }: { entry: UnifiedListEntry; state: RowState }) {
  return (
    <UnifiedAuftraegeMobileCards
      entries={[entry]}
      pagedChildren={false}
      projectAssignmentMap={{}}
      clientMap={{ client: 'Familie Berger' }}
      isAdminOrManager
      activeJobIds={none}
      rowFeedback={{
        pendingIds: state === 'Entwurf' ? record : none,
        settlingIds: state === 'Speichern' ? record : none,
      }}
      memberLookup={new Map()}
      jobAssignmentMap={{}}
      jobMenuProps={{ members: [], onJobUpdated: noop, onJobDeleted: noop }}
      projectMenuProps={{ jobs: [], onProjectUpdated: noop, onProjectDeleted: noop }}
    />
  );
}

const ROW_STATES = ['Entwurf', 'Speichern', 'Bestätigt'] as const;
type RowState = (typeof ROW_STATES)[number];

/** The phone rows of a new job, project and customer: as a draft, while saving and confirmed. */
export function ListDraftsFixture() {
  return (
    <BannerProvider>
      {ROW_STATES.map((state) => (
        <div key={state} className="px-4">
          <section aria-label={`Auftrag ${state}`}>
            <WorkRow entry={{ type: 'standalone-job', job }} state={state} />
          </section>
          <section aria-label={`Projekt ${state}`}>
            <WorkRow entry={{ type: 'project', project, childJobs: [] }} state={state} />
          </section>
          <section aria-label={`Kunde ${state}`}>
            <ClientsTable
              rows={[{ item: customerContractRow(TITLE), isOptimistic: state === 'Entwurf', tempId: null }]}
              isBusy={() => state === 'Speichern'}
              actions={{
                isArchivedView: false,
                onSaved: noop,
                onRequestRemoval: noop,
                onRestore: async () => undefined,
              }}
            />
          </section>
        </div>
      ))}
    </BannerProvider>
  );
}
