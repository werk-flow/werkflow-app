'use client';

import { useState, type ReactElement } from 'react';
import { ReceiptText } from 'lucide-react';

import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { RecordAction } from '@/components/shared/record-actions';
import type { RecordGroups } from '@/components/shared/record-groups';
import { phoneHref, routeHref } from '@/lib/ui/contact-links';
import { useOrganization } from '@/components/organization/organization-context';
import { WorkRequestEntriesSection } from '@/components/auftraege/shared/work-request-entries-section';
import { RecordPage } from '@/components/shared/record-page';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StatusPill } from '@/components/ui/badge';
import { SectionError } from '@/components/ui/section-error';
import { InlinePending } from '@/components/ui/inline-pending';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useLiveView } from '@/hooks/use-live-view';
import { readInBackground } from '@/lib/data/background-read-client';
import { isEventForRow } from '@/lib/realtime/events';
import type { OrganizationDocument } from '@/lib/documents/types';
import {
  SERVICE_CASE_STATUS_LABELS,
  SERVICE_CASE_URGENCY_LABELS,
  type ServiceCaseDetailWorkspace,
} from '@/lib/service-cases/types';
import {
  callContact,
  routeToSite,
  editCase,
  planFollowUp,
  casePath,
  caseDocumentNote,
  CaseFiles,
} from './service-case-record';
import { FollowUpDialog, RelationDialog } from './service-case-detail-dialogs';
import {
  ServiceCaseBilling,
  ServiceCaseCustomer,
  ServiceCaseEquipment,
  ServiceCaseJob,
  ServiceCaseHistory,
  ServiceCaseOrigin,
  ServiceCaseRelationsSection,
  ServiceCaseTriage,
} from './service-case-detail-sections';
import { ServiceCaseEvidenceLink } from './service-case-evidence-link';
import { ServiceCaseFormDialog } from './service-case-form-dialog';
import { formatBerlinDateTime } from '@/lib/utils';

type ServiceCaseItem = ServiceCaseDetailWorkspace['serviceCase'];

/** The case's live read over GET, outside the Server Action queue the dialogs' saves use. */
function useServiceCaseDetailLive(initial: ServiceCaseDetailWorkspace) {
  const { activeOrgId } = useOrganization();
  return useLiveView({
    tables: ['service_cases', 'client_contacts', 'client_sites'],
    initialData: initial,
    resetKey: initial.serviceCase.id,
    eventFilter: (event) => event.table !== 'service_cases' || isEventForRow(event, initial.serviceCase.id),
    read: async ({ signal }) => {
      if (!activeOrgId) return { ok: false as const };
      const result = await readInBackground(
        'service-case-detail',
        { organizationId: activeOrgId, caseNumber: initial.serviceCase.caseNumber },
        signal,
      );
      return result.success
        ? { ok: true as const, data: result.workspace }
        : { ok: false as const, error: result.error };
    },
  });
}

const invoice = lazyDialog(() =>
  import('@/components/rechnungen/create-invoice-dialog').then((mod) => mod.PresetCreateInvoiceDialog),
);

function caseQuickActions(item: ServiceCaseItem, edit: RecordAction): RecordAction[] {
  const links: RecordAction[] = [];
  if (item.contactPhone) links.push({ ...callContact, href: phoneHref(item.contactPhone) });
  if (item.routeAddress) links.push({ ...routeToSite, href: routeHref(item.routeAddress) });
  return [...links, edit];
}

function ServiceCaseDocuments({
  item,
  documents,
  documentsLoadFailed,
  isStale,
}: {
  isStale: boolean;
  item: ServiceCaseItem;
  documents: OrganizationDocument[];
  documentsLoadFailed: boolean;
}): ReactElement {
  return documentsLoadFailed ? (
    <RegionLoadError title="Dokumente und Bilder konnten nicht geladen werden" />
  ) : (
    <CaseFiles>
      <ContextualDocumentsSection
        title={`Dokumente & Bilder (${documents.length})`}
        emphasizeUpload={false}
        description={caseDocumentNote}
        documents={documents}
        documentTarget={{ kind: 'service_case', serviceCaseId: item.id }}
        contextLabel={item.caseNumber}
        canUpload={!isStale}
        canManage={!isStale}
        keepUploadedDocumentsVisible
      />
    </CaseFiles>
  );
}

type CaseLive = ReturnType<typeof useServiceCaseDetailLive>;

function caseFacts(item: ServiceCaseItem, isStale: boolean): NonNullable<RecordGroups['facts']> {
  return [
    {
      id: 'kunde',
      title: 'Kunde & Einsatzort',
      state: { kind: 'ready', content: <ServiceCaseCustomer item={item} /> },
    },
    {
      id: 'rechnung',
      state: {
        kind: 'ready',
        content: <ServiceCaseBilling item={item} isStale={isStale} />,
      },
    },
  ];
}

function caseSections(
  workspace: ServiceCaseDetailWorkspace,
  live: CaseLive,
  relations: ReactElement,
  files: ReactElement,
): Pick<RecordGroups, 'main' | 'facts' | 'side' | 'history'> {
  const item = workspace.serviceCase;
  return {
    main: [
      {
        id: 'aussage',
        title: 'Ursprüngliche Kundenaussage',
        stacked: true,
        state: {
          kind: 'ready',
          content: (
            <>
              <ServiceCaseOrigin item={item} />
              <WorkRequestEntriesSection kind="service_case" id={item.id} />
            </>
          ),
        },
      },
      {
        id: 'einschaetzung',
        title: 'Einschätzung',
        stacked: true,
        state: { kind: 'ready', content: <ServiceCaseTriage item={item} /> },
      },
      {
        id: 'auftrag',
        title: 'Operativer Auftrag',
        stacked: true,
        state: { kind: 'ready', content: <ServiceCaseJob item={item} /> },
      },
      {
        id: 'nachweise',
        state: {
          kind: 'ready',
          content: (
            <ServiceCaseEvidenceLink
              serviceCase={item}
              options={workspace.evidenceOptions}
              isStale={live.isStale}
              invalidate={live.invalidate}
              refresh={live.refresh}
            />
          ),
        },
      },
      { id: 'zusammenhaenge', state: { kind: 'ready', content: relations } },
    ],
    facts: caseFacts(item, live.isStale),
    side: {
      afterMain: [
        {
          id: 'anlagen',
          title: 'Betroffene Anlagen',
          state: { kind: 'ready', content: <ServiceCaseEquipment item={item} /> },
        },
      ],
      afterFacts: [{ id: 'dokumente', state: { kind: 'ready', content: files } }],
    },
    history: [{ id: 'verlauf', state: { kind: 'ready', content: <ServiceCaseHistory item={item} /> } }],
  };
}

function CaseFeedback({ live, item, busy }: { live: CaseLive; item: ServiceCaseItem; busy: boolean }) {
  return (
    <>
      <p className="text-action text-muted-foreground">
        {item.intakeType === 'request' ? 'Aus Anfrage übernommen' : 'Direkt erfasst'} · Aktualisiert{' '}
        {formatBerlinDateTime(item.updatedAt)}{' '}
        <InlinePending active={busy} label="Änderungen werden übernommen" />
      </p>
      {live.isStale && (
        <SectionError title="Der Servicefall konnte nicht aktualisiert werden" onRetry={live.replace}>
          Angezeigt wird der letzte bekannte Stand.
        </SectionError>
      )}
    </>
  );
}

type CaseDialog = 'edit' | 'relations' | 'follow-up' | 'invoice';

function caseTools(
  workspace: ServiceCaseDetailWorkspace,
  live: CaseLive,
  setDialog: (dialog: CaseDialog) => void,
  busy: boolean,
  waiting: boolean,
) {
  const stale = live.isStale;
  const item = workspace.serviceCase;
  const edit = { ...editCase, onClick: () => setDialog('edit'), disabled: stale };
  return {
    badges: (
      <>
        <StatusPill domain="serviceCase" state={item.status}>
          {SERVICE_CASE_STATUS_LABELS[item.status]}
        </StatusPill>
        <span>{SERVICE_CASE_URGENCY_LABELS[item.urgency]}</span>
      </>
    ),
    customer: item.clientName,
    address: item.siteAddress,
    feedback: <CaseFeedback live={live} item={item} busy={busy} />,
    action: edit,
    quick: caseQuickActions(item, edit),
    menu: [
      {
        id: 'rechnung',
        label: 'Rechnung erstellen',
        icon: ReceiptText,
        preload: invoice.preload,
        pending: waiting,
        onClick: () => setDialog('invoice'),
        disabled: stale,
      },
    ],
    next: {
      title: 'Nächster Schritt',
      detail: 'Plane eine Büro-, Gewährleistungs- oder Kundenrückfrage als bestehende Nachfassaktion.',
      action: {
        ...planFollowUp,
        onClick: () => setDialog('follow-up'),
        disabled: stale || !workspace.followUpOwners.length,
      },
    },
  };
}

export function ServiceCaseDetailContent({
  initial,
  documents,
  documentsLoadFailed,
}: {
  initial: ServiceCaseDetailWorkspace;
  documents: OrganizationDocument[];
  documentsLoadFailed: boolean;
}): ReactElement {
  const [dialog, setDialog] = useState<CaseDialog | null>(null);
  const close = () => setDialog(null);
  const live = useServiceCaseDetailLive(initial);
  const workspace = live.data ?? initial;
  const item = workspace.serviceCase;
  // Section-scoped settle window after a dialog action: the touched section
  // shows the indicator until the live read lands.
  const settling = useBusyIds<'case' | 'relations'>();
  const settleOn = (section: 'case' | 'relations') => () => void settling.run(section, live.refresh);

  const tools = caseTools(
    workspace,
    live,
    setDialog,
    settling.isBusy('case'),
    invoice.useWaiting(dialog === 'invoice'),
  );
  const relations = (
    <ServiceCaseRelationsSection
      item={item}
      isStale={live.isStale}
      busy={settling.isBusy('relations')}
      onLinkClick={() => setDialog('relations')}
    />
  );
  const files = (
    <ServiceCaseDocuments
      item={item}
      documents={documents}
      documentsLoadFailed={documentsLoadFailed}
      isStale={live.isStale}
    />
  );
  return (
    <>
      <RecordPage
        back={casePath.back}
        crumbs={casePath.crumbs}
        variant="standard"
        number={item.caseNumber}
        state={{
          kind: 'ready',
          title: item.summary,
          ...tools,
          ...caseSections(workspace, live, relations, files),
        }}
      />
      <invoice.Dialog
        open={dialog === 'invoice'}
        onOpenChange={close}
        preset={{
          client: { id: item.clientId, name: item.clientName },
          work: { kind: 'service_case', id: item.id },
        }}
      />
      {dialog === 'edit' && (
        <ServiceCaseFormDialog
          open
          onOpenChange={close}
          client={workspace.client}
          initial={item}
          onSaved={settleOn('case')}
        />
      )}
      {dialog === 'relations' && (
        <RelationDialog open onOpenChange={close} workspace={workspace} onSaved={settleOn('relations')} />
      )}
      {dialog === 'follow-up' && <FollowUpDialog open onOpenChange={close} workspace={workspace} />}
    </>
  );
}
