'use client';

import { useState, type ReactElement, type ReactNode } from 'react';

import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { useOrganization } from '@/components/organization/organization-context';
import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPageContent, ListPageRows } from '@/components/shared/list-page';
import { ListResultRow } from '@/components/shared/list-rows';
import { RegionContent, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { PendingRow } from '@/components/ui/pending-row';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useLiveView } from '@/hooks/use-live-view';
import { readInBackground } from '@/lib/data/background-read-client';
import {
  serviceCaseListQuerySchema,
  type ServiceCaseListQuery,
  type ServiceCasePage,
  type ServiceCaseStatusFilter,
} from '@/lib/service-cases/list-page';
import {
  SERVICE_CASE_STATUSES,
  SERVICE_CASE_STATUS_LABELS,
  SERVICE_CASE_URGENCY_LABELS,
  type ServiceCaseListItem,
} from '@/lib/service-cases/types';

import type { ServiceCaseCreateSubmission, ServiceCasePendingDraft } from './service-case-form-dialog';
import {
  CasePill,
  ServiceCasePhoneRow,
  ServiceCasePreview,
  ServiceCaseTableRow,
} from './service-case-list-rows';
import { CustomerSite, SERVICE_CASE_LIST, ServiceListCount, ServiceTable } from './service-list-frame';
import { createSubmissionChannel } from './submission-channel';
import { useRowPreview, type RowPreview } from './use-row-preview';
import { useCommittedPage, usePendingCreates } from './use-service-list';

const { Dialog: ServiceCaseFormDialog } = lazyDialog(() =>
  import('./service-case-form-dialog').then((module) => module.ServiceCaseFormDialog),
);

const submissions = createSubmissionChannel<ServiceCaseCreateSubmission>();

const STATUS_OPTIONS = [
  { value: 'open', label: 'Offene Servicefälle' },
  { value: 'all', label: 'Alle Status' },
  ...SERVICE_CASE_STATUSES.map((value) => ({ value, label: SERVICE_CASE_STATUS_LABELS[value] })),
];

/** The list is newest first, so a new case leads. */
function ServiceCaseRows({
  pending,
  cases,
  preview,
}: {
  pending: ServiceCasePendingDraft[];
  cases: ServiceCaseListItem[];
  preview: RowPreview<ServiceCaseListItem>;
}): ReactElement {
  return (
    <>
      <ListPageRows composed>
        {pending.map((draft) => (
          <div key={draft.id} data-pending-row="" {...unconfirmedMarker(true)}>
            <ListResultRow
              pending
              title={draft.summary}
              status={<CasePill status={draft.status} />}
              subtitle={`${draft.clientName} · ${draft.siteName}`}
              meta={SERVICE_CASE_URGENCY_LABELS[draft.urgency]}
            />
          </div>
        ))}
        {cases.map((item) => (
          <ServiceCasePhoneRow key={item.id} item={item} />
        ))}
      </ListPageRows>
      <ServiceTable columns={SERVICE_CASE_LIST.columns}>
        {pending.map((draft) => (
          <PendingRow
            key={draft.id}
            columns={SERVICE_CASE_LIST.columns}
            cells={{
              case: <span className="truncate font-semibold">{draft.summary}</span>,
              site: <CustomerSite {...draft} />,
              urgency: SERVICE_CASE_URGENCY_LABELS[draft.urgency],
              status: <CasePill status={draft.status} />,
            }}
          />
        ))}
        {cases.map((item) => (
          <ServiceCaseTableRow key={item.id} item={item} preview={preview} />
        ))}
      </ServiceTable>
    </>
  );
}

/** The status: beside the search from `md`, in the phone's sheet, and as a chip while it is set. */
function statusFilter(status: ServiceCaseStatusFilter, onChange: (status: ServiceCaseStatusFilter) => void) {
  const statusSelect = (
    <SearchableSelect
      ariaLabel="Servicefälle nach Status filtern"
      value={status}
      onChange={(value) => {
        const parsed = serviceCaseListQuerySchema.shape.status.safeParse(value);
        if (parsed.success) onChange(parsed.data);
      }}
      options={STATUS_OPTIONS}
      searchPlaceholder="Status suchen"
      emptyMessage="Kein passender Status"
    />
  );
  const filters = [
    {
      ...SERVICE_CASE_LIST.filter,
      value: status === 'all' ? 'Alle' : status === 'open' ? 'Offen' : SERVICE_CASE_STATUS_LABELS[status],
      fields: (id: string) => (
        <Field density="form" label="Status" htmlFor={id}>
          {statusSelect}
        </Field>
      ),
      opensNarrowed: status === 'open',
      // The open cases are the fresh visit's view, so they are no filter to remove.
      ...(status !== 'open' && { clear: () => onChange('open') }),
    },
  ];
  return {
    phoneFilter: <ListFilterSheet filters={filters} />,
    filters: <ListFilters filters={filters} />,
    chips: <ListFilterChips filters={filters} />,
  };
}

/**
 * The server selects the page: status scope, search and the count apply in
 * the database before the page boundary, and the URL owns that state. The
 * typed search and the chosen status stay ahead of the URL while the read is
 * under way, so both react in the first frame; each committed query remounts
 * the results.
 */
export function ServiceCaseListContent({
  initialPage,
  query,
}: {
  /** Null when the first read failed. */
  initialPage: ServiceCasePage | null;
  query: ServiceCaseListQuery;
}): ReactElement {
  const navigation = useListNavigation();
  const [search, setSearch] = useState(query.search);
  const [status, setStatus] = useState<ServiceCaseStatusFilter>(query.status);
  const shownSearch = navigation.busy ? search : query.search;
  const shownStatus = navigation.busy ? status : query.status;
  const key = `${query.search}|${query.status}|${query.page}`;
  const { page, commitPage, stale, pastEnd, pagination } = useCommittedPage(
    key,
    initialPage,
    query.page,
    'Servicefälle',
    navigation,
  );
  const preview = useRowPreview(page?.cases ?? [], key);

  function changeStatus(next: ServiceCaseStatusFilter): void {
    setSearch(shownSearch);
    setStatus(next);
    navigation.navigate({ status: next === 'open' ? null : next, page: 1 });
  }

  return (
    <ListPageContent
      search={{
        ...SERVICE_CASE_LIST.search,
        value: shownSearch,
        onChange: (value) => {
          setStatus(shownStatus);
          setSearch(value);
          navigation.navigate({ q: value, page: 1 }, 250);
        },
      }}
      {...statusFilter(shownStatus, changeStatus)}
      count={
        page && page.total > 0 ? (
          <ServiceListCount total={page.total} noun={page.total === 1 ? 'Servicefall' : 'Servicefälle'} />
        ) : null
      }
      resetKey={key}
      results={
        page
          ? {
              kind: 'ready',
              content: (
                <ServiceCaseListResults
                  page={page}
                  query={query}
                  preview={preview}
                  onCommit={commitPage}
                  stale={stale.stale}
                  pastEnd={pastEnd}
                  onResetFilters={() => {
                    setSearch('');
                    // Back to every status, not the fresh-visit default: open cases may be the very ones missing.
                    setStatus('all');
                    navigation.navigate({ q: null, status: 'all', page: null });
                  }}
                />
              ),
            }
          : { kind: 'failed', message: SERVICE_CASE_LIST.failure }
      }
      {...(pagination && { pagination })}
      {...(preview.current && {
        detail: (
          <StaleRegion {...stale} notice={null}>
            <ServiceCasePreview item={preview.current} onClose={preview.close} />
          </StaleRegion>
        ),
      })}
    />
  );
}

function ServiceCaseEmptyState({
  hasAnyCase,
  onResetFilters,
  onCreate,
}: {
  hasAnyCase: boolean;
  onResetFilters: () => void;
  onCreate: () => void;
}): ReactElement {
  return hasAnyCase ? (
    <EmptyState
      title="Keine Servicefälle gefunden"
      reason="Zu Suche und Status passt kein Servicefall."
      onReset={onResetFilters}
    />
  ) : (
    <EmptyState
      title="Noch keine Servicefälle"
      reason="Ein Servicefall entsteht, wenn eine Störung oder Reparatur gemeldet wird."
      action={
        <Button variant="outline" onClick={onCreate}>
          Ersten Servicefall erfassen
        </Button>
      }
    />
  );
}

/** The rows of one committed query: their live read and the pending creations. */
function ServiceCaseListResults({
  page,
  query,
  preview,
  onCommit,
  stale,
  pastEnd,
  onResetFilters,
}: {
  page: ServiceCasePage;
  query: ServiceCaseListQuery;
  preview: RowPreview<ServiceCaseListItem>;
  onCommit: (page: ServiceCasePage | null) => void;
  stale: boolean;
  pastEnd: RegionState | null;
  onResetFilters: () => void;
}): ReactElement {
  const { activeOrgId } = useOrganization();
  // Reads over GET, outside the Server Action queue, through the reader of the
  // first render; a same-scope event during a read queues one follow-up.
  const live = useLiveView<ServiceCasePage>({
    tables: ['service_cases'],
    initialData: page,
    read: async ({ signal }) => {
      if (!activeOrgId) return { ok: false as const, onCommit: () => onCommit(null) };
      const result = await readInBackground(
        'service-case-page',
        { ...query, organizationId: activeOrgId },
        signal,
      );
      return result.success
        ? { ok: true as const, data: result.page, onCommit: () => onCommit(result.page) }
        : { ok: false as const, error: result.error, onCommit: () => onCommit(null) };
    },
  });
  const [createOpen, setCreateOpen] = useState(false);
  const pending = usePendingCreates(submissions, page.cases, live);

  return (
    <>
      <StaleRegion stale={stale || live.isStale} onRetry={live.replace} notice={SERVICE_CASE_LIST.stale}>
        {pastEnd && pending.length === 0 ? (
          <RegionContent state={pastEnd} />
        ) : page.cases.length === 0 && pending.length === 0 ? (
          <ServiceCaseEmptyState
            hasAnyCase={page.hasAnyCase}
            onResetFilters={onResetFilters}
            onCreate={() => setCreateOpen(true)}
          />
        ) : (
          <ServiceCaseRows pending={pending} cases={page.cases} preview={preview} />
        )}
      </StaleRegion>
      {createOpen && (
        <ServiceCaseFormDialog open onOpenChange={setCreateOpen} onSubmitted={submissions.announce} />
      )}
    </>
  );
}

export function ServiceCaseCreateButton({ children }: { children: ReactNode }): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        {children}
      </Button>
      {open && <ServiceCaseFormDialog open onOpenChange={setOpen} onSubmitted={submissions.announce} />}
    </>
  );
}
