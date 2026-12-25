import Link from 'next/link';
import { ChevronRight, FileText, Image, ReceiptText, Truck, Warehouse, type LucideIcon } from 'lucide-react';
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
};
type DatedRow = Summary & { kind: 'dated'; date: string | null; time?: string; status: ReactNode };
type FileRow = Summary & {
  kind: 'file';
  icon: FileKind;
  status?: ReactNode;
  actions?: ReactNode;
};
type RecordItem =
  | DatedRow
  | FileRow
  | { kind: 'quantity'; title: string; quantity: string; status: ReactNode }
  | LineRow
  | HistoryRow;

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
type HistoryRow = {
  kind: 'history';
  date: string;
  title?: string | null;
  /** What happened in it, one line each. */
  lines?: readonly { id: string; text: string }[];
  /** Who recorded it. */
  closing?: string;
  children?: ReactNode;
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
  return (
    <div className="min-w-0 flex-1">
      <div
        // Let file titles shrink by one type step in the narrow facts column.
        style={
          item.kind === 'file' ? { fontSize: 'clamp(var(--text-action), 5cqi, var(--text-sm))' } : undefined
        }
        className={cn('text-sm font-semibold leading-5', item.link ? 'truncate' : 'wrap-anywhere')}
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

/** The date stays beside the work even when its state moves to a second line. */
function DatedSummary({ item, loading }: { item: DatedRow; loading: boolean }) {
  return (
    <>
      <div
        className="flex-1 text-action tabular-nums wrap-anywhere sm:flex-none"
        style={{ minWidth: 96, width: 110 }}
      >
        {loading ? (
          <LoadingBar className="h-3.5 w-3/4" />
        ) : (
          <div className={item.date ? undefined : 'text-muted-foreground'}>{item.date ?? 'Noch offen'}</div>
        )}
        {item.time && (
          <div className="mt-0.5 leading-4">
            {loading ? <LoadingBar second className="h-3 w-2/3" /> : item.time}
          </div>
        )}
      </div>
      <div className="flex w-full min-w-0 flex-col items-start gap-1 sm:flex-1 sm:flex-row sm:items-center sm:gap-4">
        <div className="w-full min-w-0 sm:flex-1">
          <RecordSummary item={item} loading={loading} />
        </div>
        <RowState loading={loading}>{item.status}</RowState>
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
    <div className="flex flex-col gap-x-4 gap-y-0.5 @xl:flex-row">
      <div className="min-w-0 flex-1 text-sm wrap-anywhere">
        {loading ? <LoadingBar className="h-3.5 w-2/3" /> : item.title}
      </div>
      <div className="flex items-center justify-between gap-4">
        <div
          className="flex min-w-0 flex-col justify-end text-action tabular-nums text-muted-foreground wrap-anywhere @xl:flex-row"
          style={{ width: 56 }}
        >
          {loading ? <LoadingBar className="h-3 w-full" /> : item.quantity}
        </div>
        <div className="flex min-w-0 flex-col items-end wrap-anywhere @xl:flex-row" style={{ width: 204 }}>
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
    <>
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
    </>
  );
}

function HistoryEntry({ title, lines, closing, children }: HistoryRow) {
  return (
    <div>
      {title && <p className="font-semibold">{title}</p>}
      {lines && (
        <ul className="space-y-0.5">
          {lines.map(({ id, text }) => (
            <li key={id}>{text}</li>
          ))}
        </ul>
      )}
      {children}
      {closing && <p className="mt-0.5 text-muted-foreground">{closing}</p>}
    </div>
  );
}

/** A date beside what happened then. */
function HistorySummary({ item, loading }: { item: HistoryRow; loading: boolean }) {
  return (
    <ListRow
      variant="record"
      skeleton={loading}
      className="grid gap-4 text-action wrap-anywhere"
      style={{ gridTemplateColumns: '110px minmax(0, 1fr)' }}
    >
      {loading ? (
        <LoadingBar className="h-3 w-2/3" />
      ) : (
        <div className="tabular-nums text-muted-foreground">{item.date}</div>
      )}
      {loading ? <LoadingBar className="h-3 w-3/4" /> : <HistoryEntry {...item} />}
    </ListRow>
  );
}

/** Compose in a divide-y list. A file's menu is a sibling of its link, never inside it. */
export function RecordRow({ loading = false, ...item }: RecordItem & { loading?: boolean }) {
  if (item.kind === 'history') return <HistorySummary item={item} loading={loading} />;
  if (item.kind === 'line')
    return (
      <ListRow
        variant="record"
        skeleton={loading}
        className={cn('flex min-h-13 flex-col justify-center', item.children && 'py-3')}
      >
        <LineSummary item={item} loading={loading} />
      </ListRow>
    );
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
            ? 'items-start gap-1.5 sm:items-center sm:gap-4'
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
      {item.kind === 'file' && item.actions && (
        <div className="flex min-w-11 shrink-0 justify-center">
          {loading ? <Skeleton className="size-4" /> : item.actions}
        </div>
      )}
    </div>
  );
}

/** What stands above a section's rows, fields or a sentence, and the quiet steps with their feedback below. */
export function RecordBody({
  lead,
  answer,
  children,
  actions,
  feedback,
}: {
  lead?: ReactNode;
  /** What an earlier press of the steps brought back. It stands clear of the section's sentence. */
  answer?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  feedback?: ReactNode;
}) {
  return (
    <div className="space-y-3">
      {lead}
      {answer && <div className="space-y-3 pt-2.5">{answer}</div>}
      {children}
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      {feedback}
    </div>
  );
}
