import { Calendar, Mail, MapPin, Phone } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Ref } from 'react';

import { ListPageRows } from '@/components/shared/list-page-frame';
import { ListPreview, ListResultRow } from '@/components/shared/list-rows';
import { useRecordNavigation } from '@/components/shared/record-title';
import { Section } from '@/components/shared/section';
import { InitialsStack } from '@/components/ui/avatar';
import { PlainButton } from '@/components/ui/plain-button';
import { ListTableFrame } from '@/components/ui/skeleton-table';
import { TableCell, TableRow } from '@/components/ui/table';
import { getInitials } from '@/lib/members/profile-name';
import type { RequestListEntry } from '@/lib/requests/list-page';
import {
  REQUEST_CATEGORY_LABELS,
  REQUEST_CLOSE_REASON_LABELS,
  REQUEST_SOURCE_LABELS,
  isRequestOpen,
} from '@/lib/requests/types';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { formatBerlinDateTime } from '@/lib/utils';
import { CallbackOverdueBadge, RequestStatusBadge, RequestUrgencyBadge } from './request-badges';
import { REQUEST_COLUMNS } from './request-list-frame';

function caller({ clientName, request }: RequestListEntry) {
  if (clientName) return clientName;
  if (request.callerName) return `${request.callerName} (neu)`;
  return 'Unbekannte/r Anrufer/in';
}

function Assignee({ name }: { name: string | null }) {
  if (!name) return <span className="text-muted-foreground">—</span>;
  const parts = name.split(' ');
  return (
    <InitialsStack
      names
      people={[
        { name, initials: getInitials(parts[0] ?? null, parts.length > 1 ? (parts.at(-1) ?? null) : null) },
      ]}
    />
  );
}

type RowProps = {
  entry: RequestListEntry;
  overdue: boolean;
  current: boolean;
  opener: Ref<HTMLButtonElement>;
  preview: ((id: string) => void) | undefined;
};

function DesktopRow({ entry, overdue, current, opener, preview }: RowProps) {
  const { request, convertedLabel } = entry;
  const href = `/anfragen/${request.id}`;
  const remember = useRecordNavigation();
  const router = useRouter();
  const onNavigate = () => remember?.(href, request.summary);
  const number = request.requestNumber || '—';
  const details = `${caller(entry)} · ${REQUEST_CATEGORY_LABELS[request.category]}`;
  const label = `${number} · ${details}`;
  const identity = (
    <>
      <span className="tabular-nums">{number}</span> · {details}
    </>
  );
  return (
    <TableRow
      interactive
      open={current}
      className="text-action"
      onClick={() => {
        if (preview) return preview(request.id);
        onNavigate();
        router.push(href);
      }}
      {...rowIntentPrefetch(() => router.prefetch(href))}
    >
      <TableCell identity className="max-w-0">
        <Link
          href={href}
          title={request.summary}
          onNavigate={onNavigate}
          onClick={(event) => event.stopPropagation()}
          className="block truncate rounded-sm text-sm font-semibold focus-control hover:underline"
        >
          {request.summary}
        </Link>
        <div className="text-xs text-muted-foreground" title={label}>
          {preview ? (
            <PlainButton
              ref={current ? opener : null}
              aria-label={`Vorschau: ${request.summary}, ${label}`}
              aria-pressed={current}
              className="block w-full truncate text-left"
              onClick={(event) => {
                event.stopPropagation();
                preview(request.id);
              }}
            >
              {identity}
            </PlainButton>
          ) : (
            <p className="truncate">{identity}</p>
          )}
          {convertedLabel && <p className="truncate">→ {convertedLabel}</p>}
        </div>
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <RequestStatusBadge list status={request.status} />
          <RequestUrgencyBadge urgency={request.urgency} />
          {overdue && <CallbackOverdueBadge />}
        </div>
      </TableCell>
      <TableCell>
        <span className="whitespace-nowrap tabular-nums">{formatBerlinDateTime(request.receivedAt)}</span>
      </TableCell>
      <TableCell className="max-w-0">
        <Assignee name={entry.assigneeName} />
      </TableCell>
    </TableRow>
  );
}

function RequestPhoneRow({ entry, overdue }: Pick<RowProps, 'entry' | 'overdue'>) {
  const { request, assigneeName, convertedLabel } = entry;
  const remember = useRecordNavigation();
  const href = `/anfragen/${request.id}`;
  return (
    <ListResultRow
      title={request.summary}
      status={<RequestStatusBadge list status={request.status} />}
      link={{
        href,
        onNavigate: () => remember?.(href, request.summary),
        title: request.summary,
        'aria-label': `Anfrage öffnen: ${request.summary}`,
      }}
      meta={
        <div className="min-w-0 space-y-0.5 wrap-anywhere">
          <p>
            {caller(entry)} · {REQUEST_CATEGORY_LABELS[request.category]}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="tabular-nums">{request.requestNumber || '—'}</span>
            <span>·</span>
            <span className="tabular-nums">{formatBerlinDateTime(request.receivedAt)}</span>
            <span>·</span>
            <span className="flex text-foreground">
              <RequestUrgencyBadge secondary urgency={request.urgency} />
            </span>
          </div>
          {(assigneeName || overdue || convertedLabel) && (
            <div className="flex items-center gap-1.5">
              {assigneeName && <span>{assigneeName}</span>}
              {assigneeName && (overdue || convertedLabel) && <span>·</span>}
              {overdue && (
                <span className="flex shrink-0 text-foreground">
                  <CallbackOverdueBadge secondary />
                </span>
              )}
              {convertedLabel && <span>→ {convertedLabel}</span>}
            </div>
          )}
        </div>
      }
    />
  );
}

type RequestRowsProps = Pick<RowProps, 'preview' | 'opener'> & {
  entries: RequestListEntry[];
  current: RequestListEntry | undefined;
  isOverdue: (entry: RequestListEntry) => boolean;
};

export function RequestListRows({ entries, current, isOverdue, opener, preview }: RequestRowsProps) {
  return (
    <>
      <ListPageRows composed>
        {entries.map((entry) => (
          <RequestPhoneRow key={entry.request.id} entry={entry} overdue={isOverdue(entry)} />
        ))}
      </ListPageRows>
      <ListTableFrame columns={REQUEST_COLUMNS}>
        {entries.map((entry) => (
          <DesktopRow
            key={entry.request.id}
            entry={entry}
            overdue={isOverdue(entry)}
            current={current === entry}
            opener={opener}
            preview={preview}
          />
        ))}
      </ListTableFrame>
    </>
  );
}

function CallerContact({ entry }: Pick<RowProps, 'entry'>) {
  const { request } = entry;
  if (
    !request.callerAddress &&
    !request.callerPhone &&
    !request.callerEmail &&
    !(entry.clientName && request.callerName)
  )
    return null;
  return (
    <div className="grid gap-2 text-action wrap-anywhere">
      {entry.clientName && request.callerName && <span>{request.callerName}</span>}
      {request.callerAddress && (
        <div className="flex items-center gap-2">
          <MapPin className="size-4 shrink-0" />
          {request.callerAddress}
        </div>
      )}
      {request.callerPhone && (
        <div className="flex items-center gap-2">
          <Phone className="size-4 shrink-0" />
          {request.callerPhone}
        </div>
      )}
      {request.callerEmail && (
        <div className="flex items-center gap-2">
          <Mail className="size-4 shrink-0" />
          {request.callerEmail}
        </div>
      )}
    </div>
  );
}

export function RequestPreview({
  entry,
  overdue,
  onClose,
}: Pick<RowProps, 'entry' | 'overdue'> & { onClose: () => void }) {
  const { request, assigneeName, convertedLabel } = entry;
  const callback = request.callbackDueAt && formatBerlinDateTime(request.callbackDueAt);
  const open = isRequestOpen(request);
  const facts = [
    ...(callback && !open ? [['Rückruf bis', callback]] : []),
    ['Kategorie', REQUEST_CATEGORY_LABELS[request.category]],
    ['Eingang über', REQUEST_SOURCE_LABELS[request.source]],
    ['Eingegangen', formatBerlinDateTime(request.receivedAt)],
    ['Zuständig', assigneeName || '—'],
  ];
  return (
    <ListPreview
      title={request.summary}
      number={request.requestNumber || '—'}
      href={`/anfragen/${request.id}`}
      onClose={onClose}
      meta={
        <>
          <RequestStatusBadge list status={request.status} />
          <span className="flex text-foreground">
            <RequestUrgencyBadge urgency={request.urgency} />
          </span>
          <span className="wrap-anywhere">{caller(entry)}</span>
        </>
      }
      facts={<CallerContact entry={entry} />}
    >
      {callback && open && (
        <div className="space-y-2 rounded-lg bg-panel px-4 py-3.5 text-action">
          <p className="flex items-center gap-2 font-semibold tabular-nums">
            <Calendar className="size-4" />
            Rückruf bis {callback}
          </p>
          {overdue && <CallbackOverdueBadge />}
        </div>
      )}
      <dl className="divide-y text-action">
        {facts.map(([label, value]) => (
          <div key={label} className="flex gap-2.5" style={{ paddingBlock: 'calc(var(--spacing) * 2.25)' }}>
            <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
            <dd className="tabular-nums wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
      {request.details && (
        <Section
          title="Details"
          state={{
            kind: 'ready',
            content: <p className="whitespace-pre-wrap text-sm wrap-anywhere">{request.details}</p>,
          }}
        />
      )}
      {(convertedLabel || request.closedReason) && (
        <Section
          title="Ergebnis"
          state={{
            kind: 'ready',
            content: (
              <div className="space-y-1 text-sm wrap-anywhere">
                {convertedLabel}
                {request.closedReason && <p>{REQUEST_CLOSE_REASON_LABELS[request.closedReason]}</p>}
                {request.closedNote && <p className="whitespace-pre-wrap">{request.closedNote}</p>}
              </div>
            ),
          }}
        />
      )}
    </ListPreview>
  );
}
