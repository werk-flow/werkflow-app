import Link from 'next/link';
import {
  ChevronRight,
  FileCheck2,
  FileText,
  Image,
  ReceiptText,
  Truck,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';
import { Children, type ComponentProps, type ReactNode } from 'react';
import type { StatusFamily } from '@/components/auftraege/status-classes';
import { KindIcon } from '@/components/ui/kind-icon';
import { ListRow } from '@/components/ui/list-row';
import { FigureMarker } from '@/components/ui/figure-marker';
import { Marker } from '@/components/ui/marker';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

// The rows and signs of a record's sections. They stand apart from the list rows and the shared signs, so
// a page without a record loads neither them nor their glyphs.

const FILE_GLYPHS = {
  offer: ReceiptText,
  photo: Image,
  document: FileText,
  original: FileCheck2,
} as const satisfies Readonly<Record<string, LucideIcon>>;
export type FileKind = keyof typeof FILE_GLYPHS;

/** The round sign of a file, one glyph for each kind. */
export function FileIcon({ kind }: { kind: FileKind }) {
  return <KindIcon action={FILE_GLYPHS[kind]} />;
}

const MATERIAL_SIGNS = {
  reserved: { family: null, glyph: Warehouse },
  ordered: { family: 'waiting', glyph: Truck },
} as const;
export type MaterialState = keyof typeof MATERIAL_SIGNS;

/** Where a material of the record is. The words are the caller's, as in `Marker`. */
export function MaterialMarker({ name, children }: { name: MaterialState; children: ReactNode }) {
  return (
    <Marker {...MATERIAL_SIGNS[name]} wrap>
      {children}
    </Marker>
  );
}

/** The checks below the strip carry the details. Only the supplied summary is read aloud. */
export function ReadinessStrip({
  families,
  children,
  loading,
}: {
  families: readonly StatusFamily[];
  children: ReactNode;
  loading?: boolean;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2.5 text-action text-muted-foreground">
      <span className="flex flex-wrap" style={{ gap: 3 }} aria-hidden>
        {families.map((family, index) =>
          loading ? (
            <span key={index} className="h-2 rounded-xs bg-muted" style={{ width: 22 }} />
          ) : (
            <FigureMarker key={index} family={family} bar />
          ),
        )}
      </span>
      {loading ? <Skeleton className="my-1 h-3 w-20" /> : children}
    </div>
  );
}

type Summary = {
  title: string;
  meta?: string;
  link?: Omit<ComponentProps<typeof Link>, 'children'>;
  /** A sentence or link of its own under the summary, such as why it failed. A linked row takes none. */
  below?: ReactNode;
};

// Reserve both text lines even for an unassigned job, and the status line in narrow columns.
export const PROJECT_JOB_ROW_HEIGHT = 'min-h-20 @xl:min-h-13.5';

type DatedRow = Summary & {
  kind: 'dated';
  /** A job visit keeps a wider gap after its two-line date on phones. */
  visit?: boolean;
  /** A project job shares the visit date track but stacks its status by column width. */
  projectJob?: boolean;
  date: string | null;
  /** A formatted visit in place of the plain date, or false for a hidden date column. */
  dateContent?: ReactNode;
  /** A work row's menu stands outside its link. */
  actions?: ReactNode;
  longTitle?: boolean;
  time?: string;
  status: ReactNode;
  /** The row's own step, beside its state. A linked row takes none. */
  action?: ReactNode;
};
type FileRow = Summary & {
  kind: 'file';
  icon: FileKind;
  status?: ReactNode;
  actions?: ReactNode;
};
type LineRow = {
  kind: 'line';
  title: string;
  /** At the row's right end, or below the title where both do not fit. */
  amount?: string;
  /** What the amount changed by, strong beside it. */
  change?: string;
  /** The muted lines below the title. An empty one is left out. */
  details?: readonly ReactNode[];
  /** The fields that decide about the line. */
  children?: ReactNode;
};

type RecordItem =
  | LineRow
  | DatedRow
  | FileRow
  | { kind: 'quantity'; title: string; quantity: string; status: ReactNode }
  | {
      kind: 'history';
      date: string;
      time?: string;
      /** The moment itself, for a list whose order a program reads. */
      dateTime?: string;
      children: ReactNode;
    };

/** A placeholder bar inside its text line, so the row keeps the height of its words. */
function LoadingBar({ second, className }: { second?: boolean; className: string }) {
  return (
    <div className={second ? 'h-4 flex-1' : 'flex h-5 w-full items-center'}>
      <Skeleton className={className} style={second ? { position: 'relative', top: 1 } : undefined} />
    </div>
  );
}

function RecordSummary({ item, loading }: { item: DatedRow | FileRow; loading: boolean }) {
  const state = item.kind === 'file' && item.status;
  const cut =
    item.kind === 'dated' && item.longTitle ? 'line-clamp-2 wrap-anywhere md:line-clamp-1' : 'truncate';
  return (
    <div className="min-w-0 flex-1">
      <div
        // Let file titles shrink by one type step in the narrow facts column.
        style={
          item.kind === 'file' ? { fontSize: 'clamp(var(--text-action), 5cqi, var(--text-sm))' } : undefined
        }
        className={cn('text-sm font-semibold leading-5', item.link ? cut : 'wrap-anywhere')}
      >
        {loading ? <LoadingBar className="h-3.5 w-2/3" /> : item.title}
      </div>
      {(state || item.meta) && (
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          {state && <RowState loading={loading}>{state}</RowState>}
          {loading ? (
            <LoadingBar second className="h-3 w-1/2" />
          ) : (
            <span className={item.link ? 'truncate' : 'wrap-anywhere'}>{item.meta}</span>
          )}
        </div>
      )}
      {item.below && <div className="mt-1 text-action">{item.below}</div>}
    </div>
  );
}

function RowState({ loading, children }: { loading: boolean; children: ReactNode }) {
  return loading ? (
    <Skeleton>
      <div className="invisible flex">{children}</div>
    </Skeleton>
  ) : (
    children
  );
}

function datedRowClass(item: DatedRow) {
  return cn(
    'items-start sm:gap-4',
    item.visit || item.projectJob ? 'gap-2.5' : 'gap-1.5',
    item.projectJob ? [PROJECT_JOB_ROW_HEIGHT, '@xl:items-center'] : !item.below && 'sm:items-center',
  );
}

/** The date stays beside the work even when its state moves to a second line. */
function DatedSummary({ item, loading }: { item: DatedRow; loading: boolean }) {
  const date = item.dateContent ?? item.date;
  return (
    <>
      {item.dateContent !== false && (
        <div
          className={cn(
            'w-27.5 flex-1 text-action tabular-nums wrap-anywhere sm:flex-none',
            item.visit || item.projectJob ? 'min-w-23' : 'min-w-24',
          )}
        >
          {loading ? (
            <LoadingBar className="h-3.5 w-3/4" />
          ) : (
            <div className={date ? undefined : 'text-muted-foreground'}>{date ?? 'Noch offen'}</div>
          )}
          {item.time && (
            <div className="mt-0.5 leading-4">
              {loading ? <LoadingBar second className="h-3 w-2/3" /> : item.time}
            </div>
          )}
        </div>
      )}
      <div
        className={cn(
          'flex w-full min-w-0 flex-col items-start gap-1 sm:flex-1',
          item.projectJob ? 'gap-x-4 @xl:flex-row @xl:items-center' : 'sm:flex-row sm:gap-4',
          !item.projectJob && !item.below && 'sm:items-center',
          // In a narrow dialog the row's step moves under the text, which keeps a readable width.
          item.action && 'sm:flex-wrap sm:gap-y-2',
        )}
      >
        <div
          className={cn(
            'w-full min-w-0',
            item.projectJob ? 'flex-1' : 'sm:flex-1',
            item.action && 'min-w-40',
          )}
        >
          <RecordSummary item={item} loading={loading} />
        </div>
        <RowState loading={loading}>{item.status}</RowState>
        {item.action}
      </div>
    </>
  );
}

/** Quantity and state share the second line in a narrow side column, even on a wide screen. */
function QuantitySummary({
  item,
  loading,
}: {
  item: Extract<RecordItem, { kind: 'quantity' }>;
  loading: boolean;
}) {
  return (
    <div className="flex flex-col gap-x-4 gap-y-0.5 @lg:flex-row @lg:items-center">
      <div className="min-w-0 flex-1 text-sm wrap-anywhere">
        {loading ? <LoadingBar className="h-3.5 w-2/3" /> : item.title}
      </div>
      <div className="flex items-center justify-between gap-4">
        <div className="shrink-0 basis-14 text-action tabular-nums text-muted-foreground wrap-normal @lg:text-right">
          {loading ? <LoadingBar className="h-3 w-full" /> : item.quantity}
        </div>
        <div className="flex min-w-0 flex-col items-end wrap-anywhere @lg:flex-row" style={{ width: 204 }}>
          <RowState loading={loading}>{item.status}</RowState>
        </div>
      </div>
    </div>
  );
}

/** A line of an order, a basket or a count: what it is and how much, what else is known, and its fields. */
function LineSummary({ item, loading }: { item: LineRow; loading: boolean }) {
  const details = Children.toArray(item.details);
  return (
    <ListRow
      variant="record"
      skeleton={loading}
      className={cn('flex min-h-13 flex-col justify-center', item.children && 'py-3')}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <div className="min-w-0 flex-1 basis-48 font-semibold wrap-anywhere">
          {loading ? <LoadingBar className="h-3.5 w-3/4" /> : item.title}
        </div>
        {!loading && item.amount && (
          <div className="tabular-nums">
            {item.amount}
            {item.change && <span className="ml-3 font-semibold">{item.change}</span>}
          </div>
        )}
      </div>
      {details.length > 0 && (
        <div className="mt-0.5 text-xs tabular-nums text-muted-foreground wrap-anywhere">
          {details.map((detail, index) =>
            loading ? (
              <LoadingBar key={index} second className="h-3 w-1/2" />
            ) : (
              <div key={index}>{detail}</div>
            ),
          )}
        </div>
      )}
      {item.children && <div className="mt-3">{item.children}</div>}
    </ListRow>
  );
}

/** Compose in a divide-y list. A file's menu is a sibling of its link, never inside it. */
export function RecordRow({ loading = false, ...item }: RecordItem & { loading?: boolean }) {
  if (item.kind === 'history') {
    const Moment = item.dateTime ? 'time' : 'div';
    return (
      <ListRow
        variant="record"
        skeleton={loading}
        className="grid gap-4 text-action wrap-anywhere"
        style={{ gridTemplateColumns: '110px minmax(0, 1fr)' }}
      >
        <Moment dateTime={item.dateTime} className="tabular-nums text-muted-foreground">
          {loading ? <LoadingBar className="h-3 w-2/3" /> : <span className="block">{item.date}</span>}
          {item.time &&
            (loading ? <LoadingBar className="h-3 w-1/2" /> : <span className="block">{item.time}</span>)}
        </Moment>
        {loading ? <LoadingBar className="h-3 w-3/4" /> : <div>{item.children}</div>}
      </ListRow>
    );
  }
  if (item.kind === 'line') return <LineSummary item={item} loading={loading} />;
  if (item.kind === 'quantity')
    return (
      <ListRow
        variant="record"
        skeleton={loading}
        className="@container flex min-h-13 flex-col justify-center"
      >
        <QuantitySummary item={item} loading={loading} />
      </ListRow>
    );

  const content =
    item.kind === 'dated' ? (
      <DatedSummary item={item} loading={loading} />
    ) : (
      <>
        {loading ? <Skeleton className="size-8 shrink-0 rounded-full" /> : <FileIcon kind={item.icon} />}
        <RecordSummary item={item} loading={loading} />
        {item.link && (
          <ChevronRight
            aria-hidden
            className={cn('shrink-0 text-muted-foreground', loading && 'invisible')}
          />
        )}
      </>
    );
  const link = !loading && item.link;
  return (
    <div className="@container flex min-w-0 items-center gap-3">
      <ListRow
        variant="record"
        interactive={!!item.link}
        skeleton={loading}
        asChild={!!link}
        className={cn(
          'flex min-h-13 min-w-0 flex-1',
          item.kind === 'dated'
            ? datedRowClass(item)
            : 'items-center gap-3 [&>svg]:size-5 md:[&>svg]:size-4.5',
        )}
      >
        {link ? (
          <Link title={[item.title, item.meta].filter(Boolean).join(' · ')} {...link}>
            {content}
          </Link>
        ) : (
          content
        )}
      </ListRow>
      {item.actions && (
        <div className="flex min-w-11 shrink-0 justify-center">
          {loading && item.kind === 'file' ? <Skeleton className="size-4" /> : item.actions}
        </div>
      )}
    </div>
  );
}

/** What a section holds besides its rows, one below the other. An `apart` part stands clear of the sentence above. */
export function RecordBody({ apart, children }: { apart?: boolean; children: ReactNode }) {
  return <div className={cn('space-y-3', apart && 'pt-2.5')}>{children}</div>;
}

/** The quiet steps below a section's content. */
export function RecordBodySteps({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-2">{children}</div>;
}
