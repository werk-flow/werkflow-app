'use client';

import { useState, type ReactElement } from 'react';
import { useDocumentLibraryUpload } from '@/components/dokumente/use-document-library-upload';
import { ListDropSurface } from '@/components/shared/list-drop-surface';
import { ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { RegionContent, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { useGroupRead } from '@/hooks/use-group-read';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { incomingLabels, incomingStates, type IncomingQuery } from '@/lib/incoming-invoices/list';
import type { IncomingPage } from '@/lib/incoming-invoices/page-read';
import { INCOMING_HEAD } from './invoice-area';
import { DisputedInvoicesAction, IncomingRows } from './incoming-list';
import { incomingSearch, IncomingRowsSkeleton, statusFilter } from './incoming-parts';
import { IncomingUpload } from './incoming-upload';

type Change = (update: Partial<IncomingQuery>, delay?: number) => void;
function results(
  { shown: page, stale }: ReturnType<typeof useGroupRead<IncomingPage>>,
  query: IncomingQuery,
  change: Change,
  upload: ReactElement,
): RegionState {
  if (!page)
    return {
      kind: 'failed',
      message: 'Eingangsrechnungen konnten nicht geladen werden',
      detail: 'Du kannst weiterhin Rechnungen hochladen.',
    };
  const state = loadedResults(page, query, change, upload);
  if (!stale.stale) return state;
  return {
    kind: 'ready',
    content: (
      <StaleRegion stale onRetry={stale.onRetry}>
        <RegionContent state={state} />
      </StaleRegion>
    ),
  };
}

function loadedResults(
  page: IncomingPage,
  query: IncomingQuery,
  change: Change,
  upload: ReactElement,
): RegionState {
  if (page.rows.length) return { kind: 'ready', content: <IncomingRows page={page} /> };
  if (!page.has_any)
    return {
      kind: 'empty',
      empty: {
        title: 'Noch keine Eingangsrechnungen',
        reason:
          'Lade die Rechnungen hoch, die du von Lieferanten bekommst. WerkFlow liest E-Rechnungen und trägt die Werte ein.',
        action: upload,
      },
    };
  if (query.search.trim() || query.status !== 'to_check')
    return {
      kind: 'empty',
      empty: {
        title: 'Keine Eingangsrechnungen gefunden',
        reason: 'Zu deiner Suche und dem gewählten Status passt keine Eingangsrechnung.',
        onReset: () => change({ status: 'all', search: '' }),
      },
    };
  const count = page.disputed_count;
  const checked = { title: 'Alles geprüft', reason: 'Keine Eingangsrechnung wartet auf eine Prüfung.' };
  return {
    kind: 'empty',
    empty: count
      ? {
          ...checked,
          action: <DisputedInvoicesAction count={count} show={() => change({ status: 'disputed' })} />,
        }
      : { ...checked, done: true },
  };
}

function useIncomingFilters(query: IncomingQuery, count: number | undefined) {
  const options = ([...incomingStates, 'credit_expected', 'all'] as const).map((value) => ({
    value,
    label:
      incomingLabels[value] + (value === 'credit_expected' && count !== undefined ? ' (' + count + ')' : ''),
  }));
  const navigation = useListNavigation();
  const [pending, setPending] = useState(query);
  const shown = navigation.busy ? pending : query;
  const change: Change = (update, delay = 0) => {
    const next = { ...shown, page: 1, ...update };
    setPending(next);
    navigation.navigate(
      {
        status: next.status === 'to_check' ? null : next.status,
        q: next.search || null,
        page: next.page > 1 ? next.page : null,
      },
      delay,
    );
  };
  const filters = [
    {
      ...statusFilter(shown.status),
      fields: (id: string) => (
        <Field label="Status" htmlFor={id}>
          <RadioGroup options={options} value={shown.status} onChange={(status) => change({ status })} />
        </Field>
      ),
    },
  ];
  return { shown, change, filters, busy: navigation.busy };
}

function summaryOf(page: IncomingPage | null) {
  if (!page) return '';
  if (!page.has_any) return '0 Rechnungen';
  return (
    page.to_check_count + ' zu prüfen' + (page.disputed_count ? ', ' + page.disputed_count + ' strittig' : '')
  );
}

type IncomingContentProps = { page: IncomingPage | null; query: IncomingQuery; organizationId: string };
export function IncomingContent({ page: read, query, organizationId }: IncomingContentProps) {
  useRealtimeRouterRefresh({
    tables: [
      'open_item_signals',
      'documents',
      'inventory_suppliers',
      'organization_members',
      'employee_records',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
    ],
  });
  const queryKey = `${query.status}:${query.page}:${query.search}`;
  const rows = useGroupRead(read, queryKey);
  const page = rows.shown;
  const { shown, change, filters, busy } = useIncomingFilters(query, page?.credit_expected_count);
  const { fileInputRef, uploadDialogOpen, uploadItems, setUploadDialogOpen, ...files } =
    useDocumentLibraryUpload({ canUseUploadActions: true, isNavigationPending: false });
  const choose = () => fileInputRef.current?.click();
  const upload = (
    <Button type="button" variant="outline" onClick={choose}>
      Erste Rechnung hochladen
    </Button>
  );
  return (
    <>
      <ListPage
        title={INCOMING_HEAD.title}
        nav={INCOMING_HEAD.nav}
        phoneRefresh={INCOMING_HEAD.phoneRefresh}
        summary={summaryOf(page)}
        icon="upload"
        primary={{ ...INCOMING_HEAD.primary, kind: 'action', onClick: choose }}
      >
        <ListDropSurface
          over={files.isDragActive}
          onDragOver={files.handleDragOver}
          onDragLeave={files.handleDragLeave}
          onDrop={files.handleDrop}
        >
          <ListPageContent
            search={{ ...incomingSearch, value: shown.search, onChange: (search) => change({ search }, 250) }}
            phoneFilter={<ListFilterSheet filters={filters} />}
            filters={<ListFilters filters={filters} />}
            resetKey={queryKey}
            results={
              shown.status !== query.status
                ? { kind: 'loading', skeleton: <IncomingRowsSkeleton /> }
                : results(rows, query, change, upload)
            }
            pagination={{
              label: 'Eingangsrechnungen',
              total: page?.total ?? 0,
              page: page?.page ?? 1,
              busy,
              onPageChange: (page: number) => change({ page }),
            }}
          />
        </ListDropSurface>
      </ListPage>
      <input
        type="file"
        hidden
        multiple
        ref={fileInputRef}
        onChange={(event) => {
          files.handleUpload(event.target.files);
          files.resetFileInputs();
        }}
      />
      {uploadDialogOpen && (
        <IncomingUpload
          organizationId={organizationId}
          items={uploadItems}
          onClose={() => setUploadDialogOpen(false)}
        />
      )}
    </>
  );
}
