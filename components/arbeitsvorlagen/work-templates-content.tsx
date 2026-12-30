'use client';

import { StaleRegion } from '@/components/shared/stale-region';
import { EmptyState } from '@/components/ui/empty-state';
import { useEffect, useMemo, useState, type ComponentProps, type ReactElement } from 'react';
import { useServerAction } from '@/hooks/use-server-action';
import { Archive, ChevronDown, RotateCcw } from 'lucide-react';

import {
  PageActionButton,
  PageActionUnavailable,
  usePageAction,
  usePageActionLoader,
} from '@/components/shared/page-action';
import { Badge, StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { ListFilterChips, ListFilters } from '@/components/shared/list-filters';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { RadioGroup } from '@/components/ui/radio-group';
import { RefreshButton } from '@/components/ui/refresh-button';
import { useBanner } from '@/components/ui/banner';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useLiveView, type LiveViewResult } from '@/hooks/use-live-view';
import { useOptimisticList, type OptimisticListItem } from '@/hooks/use-optimistic-list';
import { readInBackground } from '@/lib/data/background-read-client';
import { WORK_TEMPLATE_PLACEMENT } from './list-placements';
import type { InventoryLocation } from '@/lib/inventory/types';
import type { CapabilityDefinition } from '@/lib/qualifications/types';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { useGroupRead } from '@/hooks/use-group-read';
import { ListPageContent } from '@/components/shared/list-page';

import { Field } from '@/components/ui/field';
import {
  TemplateCount,
  TemplateResultRow,
  TEMPLATE_LOAD_FAILURE,
  TemplateResults,
  TemplateRows,
  TEMPLATE_REFRESH,
  TEMPLATE_TARGET,
  type TemplateStatus,
} from './template-list-frame';
import { createWorkTemplate, setWorkTemplateArchived } from '@/lib/work-templates/actions';
import {
  type WorkTemplateTargetType,
  type WorkTemplateDetail,
  type WorkTemplateSummary,
} from '@/lib/work-templates/types';

import type { TemplateEditorDialog } from './work-template-editor-dialog';
import { ERROR_MESSAGES, getId, newId, type CreateTemplateInput } from './work-template-editor-shared';

type Props = {
  initialTemplates: WorkTemplateSummary[];
  inventoryLocations: InventoryLocation[];
  capabilities: CapabilityDefinition[];
};

type TargetFilter = 'all' | WorkTemplateTargetType;
const TARGET_FILTERS: readonly { value: TargetFilter; label: string }[] = [
  { value: 'all', label: TEMPLATE_TARGET.value },
  { value: 'job', label: 'Nur Aufträge' },
  { value: 'project', label: 'Nur Projekte' },
];

const createDialog = lazyDialog(() =>
  import('./create-work-template-dialog').then((m) => m.CreateTemplateDialog),
);
const editorDialog = lazyDialog<ComponentProps<typeof TemplateEditorDialog> & { open: boolean }>(() =>
  import('./work-template-editor-dialog').then((m) => m.TemplateEditorDialog),
);

/** A published version remains usable while a new draft is being edited. */
function templateViews(
  items: OptimisticListItem<WorkTemplateSummary>[],
  search: string,
  target: TargetFilter,
) {
  const query = search.trim().toLocaleLowerCase('de');
  const matches = items.filter(
    ({ item }) =>
      (target === 'all' || item.targetType === target) &&
      (!query || `${item.name} ${item.description ?? ''}`.toLocaleLowerCase('de').includes(query)),
  );
  const active = matches.filter(({ item }) => !item.archivedAt);
  const views = {
    active,
    draft: active.filter(({ item }) => item.status === 'draft'),
    published: active.filter(({ item }) => item.currentPublishedVersionId),
    archived: matches.filter(({ item }) => item.archivedAt),
  };
  return {
    views,
    counts: {
      active: views.active.length,
      draft: views.draft.length,
      published: views.published.length,
      archived: views.archived.length,
    },
  };
}

/** The summary row a just-submitted template shows until the server confirms it. */
function optimisticTemplate(tempId: string, input: CreateTemplateInput): WorkTemplateSummary {
  return {
    id: tempId,
    targetType: input.targetType,
    archivedAt: null,
    draftVersionId: null,
    currentPublishedVersionId: null,
    name: input.name.trim(),
    description: input.description.trim() || null,
    versionNumber: 1,
    status: 'draft',
    updatedAt: new Date().toISOString(),
  };
}

function PhoneTarget({
  target,
  onChange,
}: {
  target: TargetFilter;
  onChange: (value: TargetFilter) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          data-list-filter={TEMPLATE_TARGET.label}
          aria-label={`${TEMPLATE_TARGET.label}: ${targetLabel(target)}`}
        >
          {TEMPLATE_TARGET.label}
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={target}>
          {TARGET_FILTERS.map(({ value, label }) => (
            <DropdownMenuRadioItem key={value} value={value} onSelect={() => onChange(value)}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function targetLabel(target: TargetFilter) {
  return TARGET_FILTERS.find((option) => option.value === target)?.label ?? TEMPLATE_TARGET.value;
}

function targetFilters(
  target: TargetFilter,
  onChange: (value: TargetFilter) => void,
): ComponentProps<typeof ListFilters>['filters'] {
  return [
    {
      ...TEMPLATE_TARGET,
      value: targetLabel(target),
      fields: (id) => (
        <Field label={TEMPLATE_TARGET.label} density="form" htmlFor={id}>
          <RadioGroup options={TARGET_FILTERS} value={target} onChange={onChange} stacked="phone" />
        </Field>
      ),
      ...(target !== 'all' && { clear: () => onChange('all') }),
    },
  ];
}

export function WorkTemplatesContent({ read }: { read: Props | null }) {
  const { shown, stale } = useGroupRead(read);
  if (!shown)
    return (
      <>
        <PageActionUnavailable />
        <ListPageContent results={{ kind: 'failed', message: TEMPLATE_LOAD_FAILURE }} />
      </>
    );
  return <LoadedTemplates read={shown} server={stale} />;
}

function LoadedTemplates({
  server,
  read: { initialTemplates, inventoryLocations, capabilities },
}: {
  read: Props;
  server: ReturnType<typeof useGroupRead>['stale'];
}): ReactElement {
  const [search, setSearch] = useState('');
  const [targetFilter, setTargetFilter] = useState<TargetFilter>('all');
  const [statusFilter, setStatusFilter] = useState<TemplateStatus>('active');
  // The create button lives in the page header outside the data boundary.
  const { open: createOpen, setOpen: setCreateOpen } = usePageAction();
  const [editing, setEditing] = useState<WorkTemplateDetail | null>(null);
  const { stale, retry, reload, list, busy, showBanner, openEditor, changeArchive, createTemplate } =
    useWorkTemplateRecords(initialTemplates, setEditing, server);

  usePageActionLoader(createDialog.preload, createDialog.useWaiting(createOpen));
  const { views, counts } = useMemo(
    () => templateViews(list.items, search, targetFilter),
    [list.items, search, targetFilter],
  );
  const filtered = views[statusFilter];
  const filters = targetFilters(targetFilter, setTargetFilter);
  return (
    <>
      {stale && <PageActionUnavailable />}
      <TemplateCount refresh={<RefreshButton label={TEMPLATE_REFRESH} onRefresh={retry} />}>
        {filtered.length} {filtered.length === 1 ? 'Arbeitsvorlage' : 'Arbeitsvorlagen'}
      </TemplateCount>
      <TemplateResults
        tabs={{ value: statusFilter, onChange: setStatusFilter, counts }}
        search={{ value: search, onChange: setSearch, onRefresh: retry }}
        filters={<ListFilters filters={filters} />}
        phoneFilter={<PhoneTarget target={targetFilter} onChange={setTargetFilter} />}
        chips={<ListFilterChips filters={filters} />}
        results={{
          kind: 'ready',
          content: (
            <StaleRegion stale={stale} onRetry={retry}>
              <WorkTemplateList
                hasTemplates={list.items.length > 0}
                filtered={filtered}
                isBusy={busy.isBusy}
                onResetFilters={() => {
                  setSearch('');
                  setTargetFilter('all');
                  setStatusFilter('active');
                }}
                onOpen={openEditor}
                onChangeArchive={changeArchive}
              />
            </StaleRegion>
          ),
        }}
      />
      <createDialog.Dialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreate={(input) => void createTemplate(input)}
      />
      <editorDialog.Dialog
        open={editing !== null}
        detail={editing}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        inventoryLocations={inventoryLocations}
        capabilities={capabilities}
        onChanged={async (message) => {
          await reload();
          showBanner({ variant: 'success', message });
        }}
      />
    </>
  );
}

/** The template list read live, with the row actions that open, archive and create templates. */
function useWorkTemplateRecords(
  initialTemplates: WorkTemplateSummary[],
  onEdit: (detail: WorkTemplateDetail) => void,
  server: ReturnType<typeof useGroupRead>['stale'],
) {
  // Row-scoped pending: opening or archiving one template leaves the other rows usable.
  const busy = useBusyIds();
  const { run: runCreate } = useServerAction(createWorkTemplate);
  const { showBanner } = useBanner();

  // Server props only seed the list. After a route failure, keep it inert until
  // a fresh live read commits, including when the route recovers on its own.
  const [needsRead, setNeedsRead] = useState(false);
  if (server.stale && !needsRead) setNeedsRead(true);
  const recovering = needsRead && !server.stale;

  // Reads over GET, outside the Server Action queue the create and archive saves use.
  const view = useLiveView<WorkTemplateSummary[]>({
    tables: ['work_templates', 'work_template_versions', 'work_template_applications'],
    read: async ({ signal }): Promise<LiveViewResult<WorkTemplateSummary[]>> => {
      const result = await readInBackground('work-templates', {}, signal);
      if (!result.success) return { ok: false };
      return { ok: true, data: result.data, ...(recovering && { onCommit: () => setNeedsRead(false) }) };
    },
    initialData: initialTemplates,
  });
  const { replace } = view;
  useEffect(() => {
    if (recovering) void replace();
  }, [recovering, replace]);
  const stale = server.stale || needsRead || view.isStale;
  const retry = server.stale ? server.onRetry : replace;
  const templates = view.data ?? initialTemplates;
  const reload = view.refresh;
  const list = useOptimisticList({ items: templates, getId, placement: WORK_TEMPLATE_PLACEMENT });

  function openEditor(templateId: string) {
    void busy.run(templateId, async () => {
      editorDialog.preload();
      const result = await readInBackground('work-template-detail', { templateId });
      if (!result.success) {
        showBanner({ variant: 'error', message: 'Die Arbeitsvorlage konnte nicht geladen werden.' });
        return;
      }
      onEdit(result.data);
    });
  }

  function changeArchive(template: WorkTemplateSummary) {
    void busy.run(template.id, async () => {
      const archived = !template.archivedAt;
      const result = await setWorkTemplateArchived(template.id, archived).catch(() => null);
      if (!result?.success) {
        showBanner({ variant: 'error', message: 'Der Archivstatus konnte nicht geändert werden.' });
        return;
      }
      await reload();
      showBanner({
        variant: 'success',
        message: archived ? 'Arbeitsvorlage archiviert.' : 'Arbeitsvorlage reaktiviert.',
      });
    });
  }

  // The dialog has already closed; the new draft shows as a dimmed row until the live view carries it.
  async function createTemplate(input: CreateTemplateInput): Promise<void> {
    const tempId = newId();
    const draft = optimisticTemplate(tempId, input);
    view.invalidate();
    list.insert(tempId, draft);
    const result = await runCreate(input).catch(() => null);
    if (!result?.success) {
      list.revert(
        tempId,
        result?.error === 'not_authorized'
          ? ERROR_MESSAGES.not_authorized
          : `„${draft.name}“ konnte nicht erstellt werden. Bitte versuche es erneut.`,
        (message) => showBanner({ variant: 'error', message }),
      );
      return;
    }
    list.commit(tempId, { ...draft, id: result.data.templateId });
    await reload();
    showBanner({ variant: 'success', message: 'Arbeitsvorlage wurde erstellt.' });
    openEditor(result.data.templateId);
  }

  return { stale, retry, reload, list, busy, showBanner, openEditor, changeArchive, createTemplate };
}

function WorkTemplateList({
  hasTemplates,
  filtered,
  onResetFilters,
  ...handlers
}: TemplateHandlers & {
  hasTemplates: boolean;
  filtered: OptimisticListItem<WorkTemplateSummary>[];
  onResetFilters: () => void;
}) {
  if (!hasTemplates)
    return (
      <EmptyState
        title="Noch keine Arbeitsvorlagen"
        reason="Wiederverwendbare Aufgaben, Materialplanung und Anforderungen für Aufträge und Projekte. WerkFlow bringt keine fertigen Standardvorlagen mit."
        action={<PageActionButton variant="outline">Erste Vorlage erstellen</PageActionButton>}
      />
    );
  if (filtered.length === 0)
    return (
      <EmptyState
        title="Keine Arbeitsvorlagen gefunden"
        reason="Zu Suche und Filtern passt keine Arbeitsvorlage."
        onReset={onResetFilters}
      />
    );
  return (
    <TemplateRows
      phone={filtered.map((row) => templateRow(row, true, handlers))}
      desktop={filtered.map((row) => templateRow(row, false, handlers))}
    />
  );
}

type TemplateHandlers = {
  isBusy: (templateId: string) => boolean;
  onOpen: (templateId: string) => void;
  onChangeArchive: (template: WorkTemplateSummary) => void;
};

function templateRow(
  { item: template, isOptimistic }: OptimisticListItem<WorkTemplateSummary>,
  phone: boolean,
  { isBusy, onOpen, onChangeArchive }: TemplateHandlers,
) {
  const pending = isOptimistic || isBusy(template.id);
  const open = () => onOpen(template.id);
  const target = <Badge variant="outline">{template.targetType === 'job' ? 'Auftrag' : 'Projekt'}</Badge>;
  const status = (
    <StatusPill domain="workTemplate" state={template.archivedAt ? 'archived' : template.status}>
      {template.archivedAt
        ? 'Archiviert'
        : template.status === 'draft'
          ? 'Entwurf'
          : `Version ${template.versionNumber}`}
    </StatusPill>
  );
  const actions = (
    <>
      <InlinePending active={pending} label={isOptimistic ? 'Wird erstellt' : 'Wird bearbeitet'} />
      <Button
        variant="ghost"
        size="icon"
        label={template.archivedAt ? 'Arbeitsvorlage reaktivieren' : 'Arbeitsvorlage archivieren'}
        onClick={() => onChangeArchive(template)}
        disabled={pending}
      >
        {template.archivedAt ? <RotateCcw /> : <Archive />}
      </Button>
    </>
  );
  return (
    <TemplateResultRow
      key={template.id}
      phone={phone}
      name={template.name}
      status={status}
      description={template.description || 'Keine Beschreibung'}
      target={target}
      actions={actions}
      isPending={pending}
      optimistic={isOptimistic}
      open={open}
    />
  );
}
