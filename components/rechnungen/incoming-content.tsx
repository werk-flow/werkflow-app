'use client';

import { useState, type ReactElement } from 'react';
import { useDocumentLibraryUpload } from '@/components/dokumente/use-document-library-upload';
import { ListDropSurface } from '@/components/shared/list-drop-surface';
import { ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import type { RegionState } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { RadioGroup } from '@/components/ui/radio-group';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { incomingLabels, incomingStates, type IncomingQuery } from '@/lib/incoming-invoices/list';
import type { IncomingPage } from '@/lib/incoming-invoices/page-read';
import { INCOMING_HEAD } from './invoice-area';
import { IncomingRows } from './incoming-list';
import { incomingSearch, IncomingRowsSkeleton, statusFilter } from './incoming-parts';
import { IncomingUpload } from './incoming-upload';

type Change = (update: Partial<IncomingQuery>, delay?: number) => void;
function results(
  page: IncomingPage | null,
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
          action: (
            <>
              <p>{count === 1 ? '1 Rechnung ist strittig.' : count + ' Rechnungen sind strittig.'}</p>
              <Button type="button" variant="outline" onClick={() => change({ status: 'disputed' })}>
                Strittige anzeigen
              </Button>
            </>
          ),
        }
      : { ...checked, done: true },
  };
}

const options = [...incomingStates, 'all' as const].map((value) => ({ value, label: incomingLabels[value] }));

function useIncomingFilters(query: IncomingQuery) {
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

export function IncomingContent({ page, query }: { page: IncomingPage | null; query: IncomingQuery }) {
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
  const { shown, change, filters, busy } = useIncomingFilters(query);
  const { fileInputRef, uploadDialogOpen, uploadItems, setUploadDialogOpen, ...files } =
    useDocumentLibraryUpload({ canUseUploadActions: true, isNavigationPending: false });
  const choose = () => fileInputRef.current?.click();
  const summary = page
    ? page.has_any
      ? page.to_check_count + ' zu prüfen, ' + page.disputed_count + ' strittig'
      : '0 Rechnungen'
    : '';
  return (
    <ListPage
      title={INCOMING_HEAD.title}
      nav={INCOMING_HEAD.nav}
      phoneRefresh={INCOMING_HEAD.phoneRefresh}
      summary={summary}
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
          results={
            shown.status !== query.status
              ? { kind: 'loading', skeleton: <IncomingRowsSkeleton /> }
              : results(
                  page,
                  query,
                  change,
                  <Button type="button" variant="outline" onClick={choose}>
                    Erste Rechnung hochladen
                  </Button>,
                )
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
      {uploadDialogOpen && <IncomingUpload items={uploadItems} onClose={() => setUploadDialogOpen(false)} />}
    </ListPage>
  );
}
