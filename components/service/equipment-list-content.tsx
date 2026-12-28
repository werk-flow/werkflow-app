'use client';

import { useState, type ReactElement, type ReactNode } from 'react';
import { Archive } from 'lucide-react';

import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { useOrganization } from '@/components/organization/organization-context';
import { ListFilterChips, ListFilters, ListFilterSheet } from '@/components/shared/list-filters';
import { ListPageContent, ListPageRows } from '@/components/shared/list-page';
import { RegionContent, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { UsableContent } from '@/components/shared/usable-content';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { PendingRow } from '@/components/ui/pending-row';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useLiveView } from '@/hooks/use-live-view';
import { readInBackground } from '@/lib/data/background-read-client';
import type { EquipmentListQuery, EquipmentPage } from '@/lib/installed-equipment/list-page';
import {
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_CATEGORY_LABELS,
  EQUIPMENT_STATE_LABELS,
  type EquipmentListItem,
} from '@/lib/installed-equipment/types';

import type { EquipmentCreateSubmission, EquipmentPendingDraft } from './equipment-form-dialog';
import {
  EquipmentPhoneRow,
  EquipmentPreview,
  EquipmentTableRow,
  MakeAndModel,
  equipmentHref,
  equipmentIdentity,
  equipmentStateBadge,
  stateLabel,
} from './equipment-list-rows';
import { CustomerSite, EQUIPMENT_LIST, ServiceListCount, ServiceTable } from './service-list-frame';
import { createSubmissionChannel } from './submission-channel';
import { useRowPreview, type RowPreview } from './use-row-preview';
import { useCommittedPage, usePendingCreates } from './use-service-list';

const { Dialog: EquipmentFormDialog } = lazyDialog(() =>
  import('./equipment-form-dialog').then((module) => module.EquipmentFormDialog),
);

const submissions = createSubmissionChannel<EquipmentCreateSubmission>();

/** Equipment numbers ascend, so a new Anlage lands last. */
function EquipmentRows({
  equipment,
  pending,
  preview,
}: {
  equipment: EquipmentListItem[];
  pending: EquipmentPendingDraft[];
  preview: RowPreview<EquipmentListItem>;
}): ReactElement {
  return (
    <>
      <ListPageRows composed>
        {equipment.map((item) => (
          <EquipmentPhoneRow
            key={item.id}
            item={item}
            state={stateLabel(item)}
            identity={equipmentIdentity(item)}
            href={equipmentHref(item.equipmentNumber)}
          />
        ))}
        {pending.map((draft) => (
          <div key={draft.id} data-pending-row="" {...unconfirmedMarker(true)}>
            <EquipmentPhoneRow
              item={draft}
              state={EQUIPMENT_STATE_LABELS[draft.state]}
              identity={EQUIPMENT_CATEGORY_LABELS[draft.category]}
            />
          </div>
        ))}
      </ListPageRows>
      <ServiceTable columns={EQUIPMENT_LIST.columns}>
        {equipment.map((item) => (
          <EquipmentTableRow key={item.id} item={item} preview={preview} />
        ))}
        {pending.map((draft) => (
          <PendingRow
            key={draft.id}
            columns={EQUIPMENT_LIST.columns}
            cells={{
              equipment: (
                <div className="min-w-0">
                  <div className="truncate font-semibold">{draft.name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {EQUIPMENT_CATEGORY_LABELS[draft.category]}
                  </div>
                </div>
              ),
              site: <CustomerSite {...draft} />,
              manufacturer: <MakeAndModel {...draft} />,
              state: equipmentStateBadge(EQUIPMENT_STATE_LABELS[draft.state]),
            }}
          />
        ))}
      </ServiceTable>
    </>
  );
}

type EquipmentListFilters = Pick<EquipmentListQuery, 'search' | 'category' | 'includeArchived'>;

/** The category and the archive scope: side by side from `md`, in the phone's sheet, and as chips while they are set. */
function equipmentFilters(
  { category, includeArchived }: EquipmentListFilters,
  onChange: (changes: Partial<EquipmentListFilters>) => void,
) {
  const categorySelect = (
    <Select
      value={category}
      onValueChange={(value) => {
        const next = value === 'all' ? value : EQUIPMENT_CATEGORIES.find((candidate) => candidate === value);
        if (next) onChange({ category: next });
      }}
    >
      <SelectTrigger aria-label="Anlagen nach Kategorie filtern">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">Alle Kategorien</SelectItem>
        {EQUIPMENT_CATEGORIES.map((value) => (
          <SelectItem key={value} value={value}>
            {EQUIPMENT_CATEGORY_LABELS[value]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  const archiveToggle = (
    <Button
      type="button"
      data-list-filter="Archivierte"
      variant={includeArchived ? 'selected' : 'outline'}
      onClick={() => onChange({ includeArchived: !includeArchived })}
    >
      Archivierte {includeArchived ? 'ausblenden' : 'anzeigen'}
    </Button>
  );
  const categoryFilter = {
    ...EQUIPMENT_LIST.filter,
    value: category === 'all' ? 'Alle' : EQUIPMENT_CATEGORY_LABELS[category],
    fields: (id: string) => (
      <Field density="form" label="Kategorie" htmlFor={id}>
        {categorySelect}
      </Field>
    ),
    ...(category !== 'all' && { clear: () => onChange({ category: 'all' }) }),
  };
  const archiveFilter = {
    label: 'Archivierte',
    icon: Archive,
    value: includeArchived ? 'eingeblendet' : 'ausgeblendet',
    fields: () => archiveToggle,
    opensNarrowed: includeArchived,
  };
  return {
    phoneFilter: <ListFilterSheet filters={[categoryFilter, archiveFilter]} />,
    filters: (
      <>
        <ListFilters filters={[categoryFilter]} />
        {archiveToggle}
      </>
    ),
    chips: (
      <ListFilterChips
        filters={[
          categoryFilter,
          { ...archiveFilter, ...(includeArchived && { clear: () => onChange({ includeArchived: false }) }) },
        ]}
      />
    ),
  };
}

type EquipmentListContentProps = {
  /** Null when the first read failed. */
  initialPage: EquipmentPage | null;
  query: EquipmentListQuery;
};

/**
 * The server selects the page: scope, search and the count apply in the
 * database before the page boundary, and the URL owns that state. The chosen
 * filters stay ahead of the URL while the read is under way, so they react in
 * the first frame; each committed query remounts the results.
 */
export function EquipmentListContent({ initialPage, query }: EquipmentListContentProps): ReactElement {
  const navigation = useListNavigation();
  const [filters, setFilters] = useState<EquipmentListFilters>(query);
  const shownFilters: EquipmentListFilters = navigation.busy ? filters : query;
  const key = `${query.search}|${query.category}|${query.includeArchived}|${query.page}`;
  const { page, commitPage, stale, pastEnd, pagination } = useCommittedPage(
    key,
    initialPage,
    query.page,
    'Anlagen',
    navigation,
  );
  const preview = useRowPreview(page?.equipment ?? [], key);

  function changeFilters(changes: Partial<EquipmentListFilters>): void {
    setFilters({ ...shownFilters, ...changes });
    navigation.navigate(
      {
        ...(changes.search !== undefined ? { q: changes.search } : {}),
        ...(changes.category !== undefined
          ? { category: changes.category === 'all' ? null : changes.category }
          : {}),
        ...(changes.includeArchived !== undefined ? { archived: changes.includeArchived ? '1' : null } : {}),
        page: 1,
      },
      changes.search !== undefined ? 250 : 0,
    );
  }

  return (
    <ListPageContent
      search={{
        ...EQUIPMENT_LIST.search,
        value: shownFilters.search,
        onChange: (search) => changeFilters({ search }),
      }}
      {...equipmentFilters(shownFilters, changeFilters)}
      count={
        page && page.total > 0 ? (
          <ServiceListCount total={page.total} noun={page.total === 1 ? 'Anlage' : 'Anlagen'} />
        ) : null
      }
      resetKey={key}
      results={
        page
          ? {
              kind: 'ready',
              content: (
                <EquipmentListResults
                  page={page}
                  query={query}
                  preview={preview}
                  onCommit={commitPage}
                  stale={stale.stale}
                  pastEnd={pastEnd}
                  onChangeFilters={changeFilters}
                />
              ),
            }
          : { kind: 'failed', message: EQUIPMENT_LIST.failure }
      }
      {...(pagination && { pagination })}
      {...(preview.current && {
        detail: (
          <StaleRegion {...stale} notice={null}>
            <EquipmentPreview item={preview.current} onClose={preview.close} />
          </StaleRegion>
        ),
      })}
    />
  );
}

/** Why the page is empty: no equipment at all, a search or category, or only archived equipment while it is hidden. */
function EquipmentEmptyState({
  hasAnyEquipment,
  total,
  query,
  onChangeFilters,
  onCreate,
}: {
  hasAnyEquipment: boolean;
  total: number;
  query: EquipmentListFilters;
  onChangeFilters: (changes: Partial<EquipmentListFilters>) => void;
  onCreate: () => void;
}): ReactElement {
  // `total` 0, not only an empty page: a page past the end of active equipment is no archive case.
  if (
    hasAnyEquipment &&
    total === 0 &&
    !query.includeArchived &&
    query.search === '' &&
    query.category === 'all'
  ) {
    return (
      <EmptyState
        title="Keine aktiven Anlagen"
        reason="Alle Anlagen sind archiviert."
        onReset={() => onChangeFilters({ includeArchived: true })}
        resetLabel="Archivierte anzeigen"
      />
    );
  }
  return hasAnyEquipment ? (
    <EmptyState
      title="Keine Anlagen gefunden"
      reason={`Zu Suche und Filtern passt keine Anlage.${query.includeArchived ? '' : ' Archivierte Anlagen sind ausgeblendet.'}`}
      // The archive scope stays: it is a view the user chose, and clearing it could empty the list again.
      onReset={() => onChangeFilters({ search: '', category: 'all' })}
    />
  ) : (
    <EmptyState
      title="Noch keine Anlagen"
      reason="Hier stehen die bei deinen Kunden eingebauten Heizungen, Wärmepumpen und Geräte."
      action={
        <Button variant="outline" onClick={onCreate}>
          Erste Anlage erfassen
        </Button>
      }
    />
  );
}

type EquipmentListResultsProps = {
  page: EquipmentPage;
  query: EquipmentListQuery;
  preview: RowPreview<EquipmentListItem>;
  onCommit: (page: EquipmentPage | null) => void;
  stale: boolean;
  pastEnd: RegionState | null;
  onChangeFilters: (changes: Partial<EquipmentListFilters>) => void;
};

/** The rows of one committed query: their live read and the pending creations. */
function EquipmentListResults({
  page,
  query,
  preview,
  onCommit,
  stale,
  pastEnd,
  onChangeFilters,
}: EquipmentListResultsProps): ReactElement {
  const { activeOrgId } = useOrganization();
  // Reads over GET, outside the Server Action queue, through the reader of the
  // first render; a same-scope event during a read queues one follow-up.
  const live = useLiveView<EquipmentPage>({
    tables: ['installed_equipment'],
    initialData: page,
    read: async ({ signal }) => {
      if (!activeOrgId) return { ok: false as const, onCommit: () => onCommit(null) };
      const result = await readInBackground(
        'equipment-page',
        { ...query, organizationId: activeOrgId },
        signal,
      );
      return result.success
        ? { ok: true as const, data: result.page, onCommit: () => onCommit(result.page) }
        : { ok: false as const, error: result.error, onCommit: () => onCommit(null) };
    },
  });
  const [createOpen, setCreateOpen] = useState(false);
  const pending = usePendingCreates(submissions, page.equipment, live);

  return (
    <UsableContent name="anlagen" count={page.equipment.length}>
      <StaleRegion stale={stale || live.isStale} onRetry={live.replace} notice={EQUIPMENT_LIST.stale}>
        {pastEnd && pending.length === 0 ? (
          <RegionContent state={pastEnd} />
        ) : page.equipment.length === 0 && pending.length === 0 ? (
          <EquipmentEmptyState
            hasAnyEquipment={page.hasAnyEquipment}
            total={page.total}
            query={query}
            onChangeFilters={onChangeFilters}
            onCreate={() => setCreateOpen(true)}
          />
        ) : (
          <EquipmentRows equipment={page.equipment} pending={pending} preview={preview} />
        )}
      </StaleRegion>
      {createOpen && <EquipmentCreateDialog onOpenChange={setCreateOpen} />}
    </UsableContent>
  );
}

function EquipmentCreateDialog({ onOpenChange }: { onOpenChange: (open: boolean) => void }): ReactElement {
  return (
    <EquipmentFormDialog open onOpenChange={onOpenChange} mode="create" onSubmitted={submissions.announce} />
  );
}

export function EquipmentCreateButton({ children }: { children: ReactNode }): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        {children}
      </Button>
      {open && <EquipmentCreateDialog onOpenChange={setOpen} />}
    </>
  );
}
