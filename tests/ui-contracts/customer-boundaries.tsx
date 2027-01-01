import { useEffect, useState } from 'react';
import KundenDetailLoading from '@/app/(app)/kunden/[clientId]/loading';
import MitarbeiterDetailLoading from '@/app/(app)/mitarbeiter/[userId]/loading';
import { KundenActions, KundenContent } from '@/components/kunden/kunden-content';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { BannerProvider, PressFeedback, useBanner } from '@/components/ui/banner';
import { KundenDetailContent } from '@/components/kunden/kunden-detail-content';
import { ClientActionsMenu, type ClientRowActions } from '@/components/kunden/client-actions-menu';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { clientCreations, CreateClientDialog } from '@/components/kunden/create-client-dialog';
import { CommunicationPreferencesSection } from '@/components/kunden/communication-preferences-section';
import { EditClientDialog } from '@/components/kunden/edit-client-dialog';
import { ContactLink } from '@/components/kunden/contact-link';
import { useCommunicationContactGuard } from '@/components/kunden/use-communication-contact-guard';
import { MitarbeiterDetailAssignedJobs } from '@/components/mitarbeiter/mitarbeiter-detail-assigned-jobs';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { usePendingTask } from '@/hooks/use-server-action';
import { customerListViewSchema } from '@/lib/clients/list-page';
import type { ClientContact } from '@/lib/clients/types';
import type { CustomerRelationshipBundle } from '@/lib/customer-relationships/types';
import { DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS } from '@/lib/jobs/auftraege-table-columns';
import type { Client, Job, ProjectWithDetails } from '@/lib/jobs/types';
import type { MemberDetail } from '@/lib/members/actions';
import { parseListPage } from '@/lib/ui/list-pagination';
import { useSearchParams } from './list-navigation-service-boundaries';

const organizationId = '10000000-0000-4000-8000-000000000001';
export function customerContractRow(name: string): Client {
  return {
    id: '10000000-0000-4000-8000-000000000003',
    organizationId,
    name,
    clientType: 'privat',
    customerNumber: null,
    invoiceEmail: null,
    invoiceDelivery: 'email',
    email: null,
    phone: null,
    address: null,
    notes: null,
    createdAt: '',
    updatedAt: '',
  };
}
/** The revert of a refused create: the draft leaves and the error banner says why. */
function RevertDraftButton(): React.JSX.Element {
  const { showBanner } = useBanner();
  return (
    <button
      onClick={() =>
        clientCreations.publish({
          kind: 'revert',
          tempId: 'pending-two',
          revertMessage: 'Kunde „Noch nicht gespeichert“ konnte nicht angelegt werden.',
          show: (message) => showBanner({ variant: 'error', message }),
        })
      }
    >
      Fehlgeschlagenen Entwurf entfernen
    </button>
  );
}

export function CustomerContractFixture(): React.JSX.Element {
  const committed = useSearchParams();
  const [clients, setClients] = useState<Client[] | null>(() =>
    new URLSearchParams(window.location.search).has('failed')
      ? null
      : [
          {
            ...customerContractRow('Ausgangsstand'),
            phone: '+49 30 12345678 123',
            email: 'kunde@example.com',
          },
        ],
  );
  return (
    <BannerProvider>
      <RealtimeProvider>
        <button
          onClick={() =>
            clientCreations.publish({
              kind: 'insert',
              tempId: 'pending-one',
              draft: { ...customerContractRow('Außerhalb der Seite'), id: 'pending-one' },
            })
          }
        >
          Entwurf einfügen
        </button>
        <button
          onClick={() =>
            clientCreations.publish({
              kind: 'commit',
              tempId: 'pending-one',
              confirmed: {
                ...customerContractRow('Außerhalb der Seite'),
                id: '10000000-0000-4000-8000-000000000004',
              },
            })
          }
        >
          Speichern bestätigen
        </button>
        <button
          onClick={() =>
            clientCreations.publish({
              kind: 'insert',
              tempId: 'pending-two',
              draft: { ...customerContractRow('Noch nicht gespeichert'), id: 'pending-two' },
            })
          }
        >
          Weiteren Entwurf einfügen
        </button>
        <RevertDraftButton />
        <button
          onClick={() =>
            clientCreations.publish({
              kind: 'commit',
              tempId: 'old-scope',
              confirmed: {
                ...customerContractRow('Fremder Kunde'),
                organizationId: '10000000-0000-4000-8000-000000000002',
              },
            })
          }
        >
          Alte Organisationsantwort liefern
        </button>
        <button onClick={() => setClients([customerContractRow('Alter Serverstand')])}>
          Serverantwort liefern
        </button>
        <button onClick={() => setClients(null)}>Serverantwort fehlgeschlagen</button>
        <KundenActions>
          <KundenContent
            scopeKey="contract"
            organizationId={organizationId}
            snapshot={{ clients, total: 61 }}
            page={parseListPage(committed.get('page') ?? '2')}
            searchQuery={committed.get('q') ?? 'Kontakt'}
            view={customerListViewSchema.catch('aktiv').parse(committed.get('ansicht'))}
          />
        </KundenActions>
      </RealtimeProvider>
    </BannerProvider>
  );
}

/** The create dialog on its own, its save held at the write gate. */
export function CreateClientContractFixture(): React.JSX.Element {
  return (
    <BannerProvider>
      <PressFeedback />
      <main>
        <h1>Komponentenverträge</h1>
        <CreateClientDialog />
        <InvoiceDeliveryEditFixture />
      </main>
    </BannerProvider>
  );
}

declare global {
  interface Window {
    uiContractClientDeliveryChangedElsewhere?: () => void;
    /** Each move of focus out of a dialog, named by the control it went to. */
    uiContractDialogFocusLeaks: string[] | undefined;
    /** Settles once the open menu ran its focus return on closing; a spec sets it on the menu it opened. */
    uiContractMenuFocusReturn: Promise<void> | undefined;
  }
}

/**
 * Records each move of focus out of a dialog. A modal dialog's trap takes
 * focus back while it leaves, so the control outside never holds it: only the
 * focusout from the dialog shows the move.
 */
function recordDialogFocusLeaks(): void {
  if (window.uiContractDialogFocusLeaks) return;
  const leaks: string[] = [];
  window.uiContractDialogFocusLeaks = leaks;
  document.addEventListener('focusout', (event) => {
    const from = event.target instanceof Element ? event.target.closest('[role="dialog"]') : null;
    const to = event.relatedTarget instanceof Element ? event.relatedTarget : null;
    if (from && to && !from.contains(to)) leaks.push(to.textContent ?? '');
  });
}

const ROW_ACTIONS: ClientRowActions = {
  isArchivedView: false,
  onSaved: () => undefined,
  onRequestRemoval: () => undefined,
  onRestore: async () => undefined,
};

/** A row menu inside an open dialog: closing the menu returns focus to its trigger in that dialog. */
function MenuInDialog(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button onClick={() => setOpen(true)}>Auswahl öffnen</Button>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Kunde auswählen</DialogTitle>
          <DialogDescription>Ein Kunde mit seinem Aktionsmenü.</DialogDescription>
        </DialogHeader>
        <ClientActionsMenu client={customerContractRow('Sanitär Kaya')} actions={ROW_ACTIONS} />
      </DialogContent>
    </Dialog>
  );
}

/** A customer row's actions menu and the edit dialog its „Bearbeiten“ opens. */
export function CustomerMenuEditContractFixture(): React.JSX.Element {
  const [name, setName] = useState('Heizungsbau Weber');
  recordDialogFocusLeaks();
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <section aria-label="Kundenzeile">
          <ClientActionsMenu client={customerContractRow(name)} actions={ROW_ACTIONS} />
        </section>
        <Button onClick={() => setName('Heizungsbau Weber GmbH')}>Kundendaten aktualisieren</Button>
        <MenuInDialog />
      </main>
    </BannerProvider>
  );
}

const workRecord = {
  organizationId,
  clientId: customerContractRow('').id,
  description: null,
  executionVersion: 0,
  siteId: null,
  contactId: null,
  createdBy: 'contract-admin',
  createdAt: '',
  updatedAt: '',
};
const workJob = (id: string, title: string, values: Partial<Job> = {}): Job => ({
  ...workRecord,
  id,
  title,
  projectId: null,
  jobNumber: `AUF-${id}`,
  status: 'nicht_bearbeitet',
  executionState: 'not_started',
  priority: 'mittel',
  plannedDate: null,
  plannedTime: null,
  estimatedDurationMinutes: null,
  plannedWorkingMinutes: null,
  actualCompletionDate: null,
  location: null,
  ...values,
});
const WORK_PROJECT: ProjectWithDetails = {
  ...workRecord,
  id: 'contract-project',
  name: 'Badsanierung',
  projectNumber: 'PRJ-1',
  statusOverride: null,
  executionStateOverride: null,
  executionOverrideReason: null,
  plannedStartDate: '2026-12-03',
  plannedEndDate: null,
  client: null,
  jobCount: 1,
  completedJobCount: 0,
  inProgressJobCount: 0,
  parkedJobCount: 0,
};
const LINKED_WORK = {
  jobs: [
    workJob('1', 'Pumpe tauschen', { plannedDate: '2026-12-01' }),
    workJob('2', 'Ventil dichten', { plannedDate: '2026-12-02', executionState: 'in_progress' }),
    workJob('3', 'Wanne setzen', { projectId: WORK_PROJECT.id }),
  ],
  projects: [WORK_PROJECT],
  clientMap: { [workRecord.clientId]: 'Sanitär Kaya' },
  jobAssignmentMap: {},
  nextVisits: {
    '1': {
      date: '2026-12-10',
      endDate: '2026-12-10',
      startAt: '2026-12-10T06:30:00.000Z',
      endAt: '2026-12-10T14:15:00.000Z',
    },
  },
};

const payment = { paymentDueDays: 14, discountDays: null, discountBasisPoints: null };
const workClient = {
  ...customerContractRow('Wohnungsbaugenossenschaft Sonnenhang eG'),
  createdAt: '2026-03-02T08:00:00Z',
  customerNumber: 'KD-10012',
  address: 'Am Sonnenhang 1, 51065 Köln',
  phone: '0221 4710100',
};
const followUp: CustomerRelationshipBundle['followUps'][number] = {
  clientId: workClient.id,
  id: 'todo',
  title: 'Freigabe für Haus 5 einholen',
  note: 'Frau Overmann wollte bis Donnerstag zurückrufen.',
  sourceType: null,
  sourceId: null,
  sourceLabel: null,
  sourceHref: null,
  status: 'open',
  dueAt: '2099-12-10T15:00:00Z',
  ownerUserId: 'contract-admin',
  ownerName: 'Sabine Kirsch',
  ownerIsActiveManager: true,
  resolutionNote: null,
  createdBy: 'contract-admin',
  updatedBy: 'contract-admin',
  createdAt: workClient.createdAt,
  updatedAt: workClient.createdAt,
  completedBy: null,
  completedAt: null,
  cancelledBy: null,
  cancelledAt: null,
};

/** The same customer while loading and after all of its reads settle. */
export function CustomerWorkContractFixture(): React.JSX.Element {
  const [failed, setFailed] = useState(false);
  const [recordFailed, setRecordFailed] = useState(false);
  const [requestsFailed, setRequestsFailed] = useState(false);
  const [ownerHasAccess, setOwnerHasAccess] = useState(true);
  return (
    <BannerProvider>
      <RealtimeProvider>
        <main>
          <h1>Komponentenverträge</h1>
          <Button onClick={() => setFailed(!failed)}>Arbeitsdaten umschalten</Button>
          <Button onClick={() => setRecordFailed(!recordFailed)}>Kundendaten umschalten</Button>
          <Button onClick={() => setRequestsFailed(!requestsFailed)}>Anfragen umschalten</Button>
          <Button onClick={() => setOwnerHasAccess(!ownerHasAccess)}>Zugang umschalten</Button>
          <div role="group" aria-label="Kunde lädt">
            <KundenDetailLoading />
          </div>
          <div role="group" aria-label="Geladene Arbeit">
            <KundenDetailContent
              read={
                recordFailed
                  ? null
                  : {
                      client: workClient,
                      archivedAt: null,
                      sourceNumber: null,
                      relations: { contacts: [], sites: [] },
                      siteRoles: [],
                      documents: [],
                      equipment: [],
                      equipmentLoadFailed: false,
                      currentUserId: 'contract-admin',
                      linkedWork: failed ? null : LINKED_WORK,
                      members: [],
                      visibleColumns: DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS,
                      relationshipBundle: {
                        ...COMMUNICATION_BUNDLE,
                        communicationSettings: null,
                        followUps: [{ ...followUp, ownerIsActiveManager: ownerHasAccess }],
                        followUpOwners: [
                          ...(ownerHasAccess ? [{ userId: 'contract-admin', name: 'Sabine Kirsch' }] : []),
                          { userId: 'contract-office', name: 'Jana Weber' },
                        ],
                      },
                      offers: { entries: [], total: 0, hasAnyOffer: false },
                      conditions: { versions: [], total: 0, applyingId: null },
                      paymentTerms: { version: 0, own: null, organization: payment, applying: payment },
                      requests: requestsFailed ? null : [],
                    }
              }
            />
          </div>
        </main>
      </RealtimeProvider>
    </BannerProvider>
  );
}

const WORK_MEMBER: MemberDetail = {
  userId: 'contract-member',
  firstName: 'Jana',
  lastName: 'Weber',
  email: 'jana.weber@example.com',
  role: 'employee',
  joinedAt: '',
};

/** A person's work on its page, under the page's own loading view. */
export function EmployeeWorkContractFixture(): React.JSX.Element {
  return (
    <BannerProvider>
      <RealtimeProvider>
        <main>
          <h1>Komponentenverträge</h1>
          <MitarbeiterDetailLoading />
          <PageShell>
            <PageBody>
              <MitarbeiterDetailAssignedJobs
                member={WORK_MEMBER}
                jobs={LINKED_WORK.jobs.slice(0, 1)}
                projects={[]}
                clientMap={LINKED_WORK.clientMap}
                jobAssignmentMap={{}}
                members={[]}
                isAdminOrManager
                visibleColumns={DEFAULT_VISIBLE_AUFTRAEGE_COLUMNS}
              />
            </PageBody>
          </PageShell>
        </main>
      </RealtimeProvider>
    </BannerProvider>
  );
}

const COMMUNICATION_CONTACTS: ClientContact[] = [
  { id: 'contract-contact-anna', name: 'Anna Ansprechpartnerin', isActive: true },
  { id: 'contract-contact-emil', name: 'Emil Ehemalig', isActive: false },
].map((contact) => ({
  ...contact,
  organizationId,
  clientId: 'contract-client',
  role: null,
  email: null,
  phone: '+49 30 5550100',
  notes: null,
  siteId: null,
  siteRole: null,
  isPrimary: false,
  createdBy: null,
  createdAt: '',
  updatedAt: '',
}));

const COMMUNICATION_BUNDLE: CustomerRelationshipBundle = {
  timeline: { items: [], nextCursor: null },
  followUps: [],
  followUpOwners: [],
  communicationSettings: {
    id: 'contract-settings',
    clientId: 'contract-client',
    preferredContactId: 'contract-contact-emil',
    preferredChannel: 'phone',
    doNotContactInstruction: 'Nur nach Rücksprache anrufen.',
    contactTimeNote: 'ab 16 Uhr',
    languageNote: 'Deutsch',
    accessibilityNote: null,
    sourceNote: 'Kundengespräch',
    updatedBy: 'contract-admin',
    updatedAt: '',
  },
  communicationPreferences: [],
};

/** A customer's „Kontaktvorgaben“ with both dialogs, and a contact link the contact guard stops. */
export function CustomerCommunicationContractFixture(): React.JSX.Element {
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <CommunicationDialogs />
      </main>
    </BannerProvider>
  );
}

function CommunicationDialogs(): React.JSX.Element {
  const { run, isPending } = usePendingTask();
  const guard = useCommunicationContactGuard({ clientId: 'contract-client' });
  return (
    <>
      <Button
        onClick={() =>
          guard.requestContact({
            contactId: 'contract-contact-anna',
            contactName: 'Anna Ansprechpartnerin',
            channel: 'phone',
            href: 'tel:+49305550100',
          })
        }
      >
        Anna anrufen
      </Button>
      <CommunicationPreferencesSection
        clientId="contract-client"
        contacts={COMMUNICATION_CONTACTS}
        bundle={COMMUNICATION_BUNDLE}
        isPending={isPending}
        isSettling={false}
        onSaved={() => undefined}
        runTask={run}
      />
      <p>
        <ContactLink
          contactId={null}
          contactName="Contract GmbH"
          channel="phone"
          value="030 555 0199"
          onRequestContact={guard.requestContact}
        />
      </p>
      {guard.dialog}
    </>
  );
}

function InvoiceDeliveryEditFixture(): React.JSX.Element {
  const [client, setClient] = useState<Client>({
    ...customerContractRow('Erika Musterfrau'),
    customerNumber: 'A-01',
    email: 'erika@lindenhof.example',
    phone: '030 5550100',
    address: 'Lindenweg 1, 10115 Berlin',
    notes: 'Schlüssel beim Hausmeister',
    invoiceEmail: 'original@lindenhof.example',
    invoiceDelivery: 'post',
  });
  const [open, setOpen] = useState(false);
  useEffect(() => {
    window.uiContractClientDeliveryChangedElsewhere = () =>
      setClient((current) => ({
        ...current,
        invoiceEmail: 'changed@lindenhof.example',
        invoiceDelivery: 'email',
      }));
    return () => {
      delete window.uiContractClientDeliveryChangedElsewhere;
    };
  }, []);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Kundenbearbeitung öffnen</Button>
      <EditClientDialog client={client} open={open} onOpenChange={setOpen} />
    </>
  );
}
