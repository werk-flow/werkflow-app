import type { ComponentProps, ReactNode } from 'react';
import { ListContentFrame } from '@/components/shared/list-page-frame';
import { PageHeaderSlot, PageHeaderActions } from '@/components/shared/page-action';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import {
  ColumnsTableHeader,
  hiddenHeader,
  SkeletonRows,
  type SkeletonColumn,
} from '@/components/ui/skeleton-table';
import { PlainButton } from '@/components/ui/plain-button';
import { ListRowActions, TableActionsCell } from '@/components/ui/row-actions';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';

export const TEMPLATE_PRIMARY = { label: 'Vorlage', docked: true };
export const TEMPLATE_TARGET = 'Aufträge und Projekte';
export const TEMPLATE_OPEN = 'Öffnen';
export const TEMPLATE_LOAD_FAILURE = 'Arbeitsvorlagen konnten nicht geladen werden';

export type TemplateStatus = 'active' | 'draft' | 'published' | 'archived';
const TEMPLATE_TABS: { value: TemplateStatus; label: string; hidePhoneCount: boolean }[] = [
  { value: 'active', hidePhoneCount: true, label: 'Aktive Vorlagen' },
  { value: 'draft', hidePhoneCount: true, label: 'Entwürfe' },
  { value: 'published', hidePhoneCount: true, label: 'Veröffentlicht' },
  { value: 'archived', hidePhoneCount: true, label: 'Archiv' },
];
type Content = ComponentProps<typeof ListContentFrame<TemplateStatus>>;

export function TemplateResults({
  tabs,
  search,
  filters,
  results,
}: Pick<Content, 'filters' | 'results'> & {
  tabs:
    | { loading: true }
    | {
        value: TemplateStatus;
        onChange: (status: TemplateStatus) => void;
        counts: Record<TemplateStatus, number>;
      };
  search:
    | { loading: true }
    | { value: string; onChange: (value: string) => void; onRefresh: () => Promise<unknown> };
}) {
  return (
    <ListContentFrame
      tabs={{ label: 'Status filtern', items: TEMPLATE_TABS, ...tabs }}
      search={{
        label: 'Arbeitsvorlagen suchen',
        placeholder: 'Arbeitsvorlagen suchen…',
        refresh: 'Tabelle aktualisieren',
        ...search,
      }}
      filters={
        filters ?? (
          <ButtonSkeleton variant="outline" buttonClassName="text-base font-normal gap-2">
            {TEMPLATE_TARGET}
            <svg />
          </ButtonSkeleton>
        )
      }
      results={results}
    />
  );
}

const actionSkeleton = (
  <div className="flex items-center gap-2">
    <ButtonSkeleton size="sm" variant="outline">
      {TEMPLATE_OPEN}
    </ButtonSkeleton>
    <IconButtonSkeleton />
  </div>
);
const COLUMNS: SkeletonColumn[] = [
  {
    id: 'name',
    header: 'Name',
    skeleton: (
      <div className="space-y-1">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    ),
  },
  { id: 'target', header: 'Ziel', className: 'w-28', skeleton: <Skeleton className="h-5 w-16" /> },
  { id: 'status', header: 'Status', className: 'w-32', skeleton: <Skeleton className="h-5 w-20" /> },
  { id: 'actions', header: hiddenHeader('Aktionen'), className: 'w-36', skeleton: actionSkeleton },
];

export function TemplateRows({ phone, desktop }: { phone: ReactNode; desktop: ReactNode }) {
  // Use the maintenance list’s 48rem container. Beside the sidebar a tablet
  // would otherwise leave less than a word between the name and the badges.
  return (
    <div className="@container/maintenance">
      <div className="divide-y @3xl/maintenance:hidden">{phone}</div>
      <div className="hidden @3xl/maintenance:block">
        <Table list>
          <ColumnsTableHeader columns={COLUMNS} />
          <TableBody>{desktop}</TableBody>
        </Table>
      </div>
    </div>
  );
}

function phoneContent(
  name: ReactNode,
  status: ReactNode,
  description: ReactNode,
  target: ReactNode,
  actions: ReactNode,
) {
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        {name}
        {status}
      </div>
      <div className="mt-0.5 truncate text-xs text-muted-foreground">{description}</div>
      <div className="mt-0.5 flex items-center justify-between gap-2">
        {target}
        {actions}
      </div>
    </>
  );
}

export function TemplateResultRow({
  phone,
  name,
  description,
  status,
  target,
  actions,
  isPending,
  optimistic,
  open,
}: {
  phone: boolean;
  name: string;
  description: string;
  status: ReactNode;
  target: ReactNode;
  actions: ReactNode;
  isPending: boolean;
  optimistic: boolean;
  open: () => void;
}) {
  const title = (
    <PlainButton
      className="block max-w-full truncate text-left text-sm font-semibold press-link"
      title={name}
      disabled={isPending}
      onClick={(event) => {
        event.stopPropagation();
        open();
      }}
    >
      {name}
    </PlainButton>
  );
  if (phone)
    return (
      <ListRow
        variant="result"
        interactive={!isPending}
        unconfirmed={optimistic}
        aria-busy={isPending}
        onClick={isPending ? undefined : open}
      >
        {phoneContent(
          title,
          status,
          description,
          target,
          <ListRowActions className="flex items-center gap-2">{actions}</ListRowActions>,
        )}
      </ListRow>
    );
  return (
    <TableRow
      className="group"
      interactive={!isPending}
      unconfirmed={optimistic}
      aria-busy={isPending}
      onClick={isPending ? undefined : open}
    >
      <TableCell className="max-w-0" identity>
        {title}
        <div className="truncate text-xs text-muted-foreground" title={description}>
          {description}
        </div>
      </TableCell>
      <TableCell>{target}</TableCell>
      <TableCell>{status}</TableCell>
      <TableActionsCell>
        <div className="flex items-center gap-2">{actions}</div>
      </TableActionsCell>
    </TableRow>
  );
}

/** Reserve the mobile summary line before the portal can mount. */
export function TemplateSummary() {
  return (
    <div className="min-h-5">
      <PageHeaderSlot />
    </div>
  );
}

export function WorkTemplatesContentSkeleton() {
  const count = 4;
  const row = phoneContent(
    <Skeleton className="h-5 w-1/2" />,
    <Skeleton className="h-5 w-20" />,
    <Skeleton className="my-0.5 h-3 w-2/3" />,
    <Skeleton className="h-5 w-16" />,
    actionSkeleton,
  );
  return (
    <>
      <PageHeaderActions>
        <Skeleton className="h-5 w-24" />
      </PageHeaderActions>
      <TemplateResults
        tabs={{ loading: true }}
        search={{ loading: true }}
        results={{
          kind: 'loading',
          skeleton: (
            <TemplateRows
              phone={Array.from({ length: count }, (_, index) => (
                <ListRow variant="result" key={index} interactive skeleton>
                  {row}
                </ListRow>
              ))}
              desktop={<SkeletonRows columns={COLUMNS} rows={count} interactive />}
            />
          ),
        }}
      />
    </>
  );
}
