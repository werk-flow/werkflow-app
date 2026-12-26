'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { ReportStatusBadge } from '@/components/problem-reports/report-status-badge';
import { ListPagePager, ListPageRows } from '@/components/shared/list-page';
import { pagePastTheEnd } from '@/components/shared/list-pagination';
import type { RegionState } from '@/components/shared/section';
import { ListRow } from '@/components/ui/list-row';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TableCell, TableRow } from '@/components/ui/table';
import { useListNavigation } from '@/hooks/use-list-navigation';
import {
  SUPPORT_QUEUE_BUCKET_FILTERS,
  type SupportQueueBucketFilter,
  type SupportQueueQuery,
} from '@/lib/problem-reports/schemas';
import { PROBLEM_REPORT_BUCKET_LABELS } from '@/lib/problem-reports/support-messages';
import { supportReportHref } from '@/lib/problem-reports/support-queue-query';
import type { SupportQueueEntry, SupportQueuePage } from '@/lib/problem-reports/types';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';
import { formatBerlinDateTime } from '@/lib/utils';
import { BucketBadge, NOT_SORTED, REPORT_PAGE, ScrubbedText } from './report-labels';
import { SupportQueueFrame, SupportQueueTable } from './support-queue-columns';

// Support's queue: every organization's reports, oldest first. A row shows
// the scrubbed copy, or the report's scrub state while it has none; the
// original opens only on the report's own page.

const NOT_ASSIGNED = 'Niemand';
const FILED_FOR_CALLER = 'telefonisch aufgenommen';

function reportTitle(entry: SupportQueueEntry): string {
  return `Nr. ${entry.number}`;
}

function QueueRow({ entry }: { entry: SupportQueueEntry }) {
  const id = useId();
  return (
    <ListRow variant="result" interactive asChild>
      <Link
        href={supportReportHref(entry.id)}
        className="grid grid-cols-1 gap-0.5"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-status ${id}-details`}
      >
        <span className="flex items-center gap-3">
          <span id={`${id}-title`} className="flex min-w-0 flex-1 font-semibold">
            {/* A long organization name gives way; the number always shows. */}
            <span className="min-w-0 truncate">{entry.organizationName}</span>
            <span className="shrink-0 whitespace-pre"> · {reportTitle(entry)}</span>
          </span>
          <span id={`${id}-status`} className="shrink-0">
            <ReportStatusBadge status={entry.status} />
          </span>
        </span>
        <span id={`${id}-details`} className="grid grid-cols-1 gap-0.5">
          <span>
            <BucketBadge bucket={entry.bucket} />
          </span>
          <span className="text-sm wrap-anywhere">
            <ScrubbedText entry={entry} clamp />
          </span>
          <span className="text-xs wrap-anywhere text-muted-foreground">
            {formatBerlinDateTime(entry.createdAt)} · {REPORT_PAGE.triage.assignee}:{' '}
            {entry.assigneeName ?? NOT_ASSIGNED}
            {entry.filedForCaller ? ` · ${FILED_FOR_CALLER}` : ''}
          </span>
        </span>
      </Link>
    </ListRow>
  );
}

function QueueTableRow({ entry }: { entry: SupportQueueEntry }) {
  const router = useRouter();
  const href = supportReportHref(entry.id);
  return (
    <TableRow
      interactive
      onClick={() => router.push(href)}
      {...rowIntentPrefetch(() => router.prefetch(href))}
    >
      <TableCell className="tabular-nums">{formatBerlinDateTime(entry.createdAt)}</TableCell>
      <TableCell className="wrap-anywhere">
        <Link
          href={href}
          className="rounded-sm font-semibold hover:underline focus-control"
          onClick={(event) => event.stopPropagation()}
        >
          {entry.organizationName} · {reportTitle(entry)}
        </Link>
        {entry.filedForCaller && (
          <span className="block text-xs text-muted-foreground">{FILED_FOR_CALLER}</span>
        )}
      </TableCell>
      <TableCell className="wrap-anywhere">
        <ScrubbedText entry={entry} clamp />
      </TableCell>
      <TableCell>
        <ReportStatusBadge status={entry.status} />
        {/* A tablet has no room for a sixth column beside the report's text. */}
        <div className="mt-1 lg:hidden">
          <BucketBadge bucket={entry.bucket} />
        </div>
      </TableCell>
      <TableCell className="hidden lg:table-cell">
        <BucketBadge bucket={entry.bucket} />
      </TableCell>
      <TableCell className="wrap-anywhere">
        {entry.assigneeName ?? <span className="text-muted-foreground">{NOT_ASSIGNED}</span>}
      </TableCell>
    </TableRow>
  );
}

const BUCKET_FILTER_LABELS: Record<SupportQueueBucketFilter, string> = {
  alle: 'Alle',
  ohne: NOT_SORTED,
  ...PROBLEM_REPORT_BUCKET_LABELS,
};

/** One tap opens the choices: a single filter needs no sheet. */
function BucketFilter({
  value,
  onChange,
}: {
  value: SupportQueueBucketFilter;
  onChange: (value: SupportQueueBucketFilter) => void;
}) {
  const label = REPORT_PAGE.triage.bucket;
  return (
    <Select
      value={value}
      onValueChange={(next) =>
        onChange(SUPPORT_QUEUE_BUCKET_FILTERS.find((bucket) => bucket === next) ?? 'alle')
      }
    >
      <SelectTrigger className="h-11 w-auto max-w-full md:h-9" aria-label={label}>
        <SelectValue>
          <span className="font-medium text-muted-foreground">
            {label}: <span className="font-semibold text-foreground">{BUCKET_FILTER_LABELS[value]}</span>
          </span>
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {SUPPORT_QUEUE_BUCKET_FILTERS.map((bucket) => (
          <SelectItem key={bucket} value={bucket}>
            {BUCKET_FILTER_LABELS[bucket]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function queueResults(
  page: SupportQueuePage | null,
  query: SupportQueueQuery,
  open: (changes: Partial<SupportQueueQuery>) => void,
): RegionState {
  if (!page) return { kind: 'failed', message: 'Die Meldungen konnten nicht geladen werden' };
  if (page.entries.length > 0)
    return {
      kind: 'ready',
      content: (
        <>
          <ListPageRows composed>
            {page.entries.map((entry) => (
              <QueueRow key={entry.id} entry={entry} />
            ))}
          </ListPageRows>
          <SupportQueueTable>
            {page.entries.map((entry) => (
              <QueueTableRow key={entry.id} entry={entry} />
            ))}
          </SupportQueueTable>
        </>
      ),
    };
  if (page.total > 0) return pagePastTheEnd(() => open({ page: 1 }));
  return {
    kind: 'empty',
    empty:
      query.status !== 'offen' || query.bucket !== 'alle'
        ? {
            title: 'Keine Meldungen gefunden',
            reason: 'Zu Status und Einordnung passt keine Meldung.',
            onReset: () => open({ status: 'offen', bucket: 'alle' }),
          }
        : {
            title: 'Keine offenen Meldungen',
            reason:
              'Jede Meldung ist bearbeitet; eine neue steht hier, die älteste zuerst. Für einen Anruf nimmst du die Meldung selbst auf.',
            done: true,
          },
  };
}

/** The filters stay on screen when the read failed: `page` is null then. */
export function SupportQueue({ page, query }: { page: SupportQueuePage | null; query: SupportQueueQuery }) {
  const navigation = useListNavigation();
  // A pressed tab and a chosen bucket show at once; the rows follow with the page.
  const [chosen, setChosen] = useState(query);
  const shown = navigation.busy ? chosen : query;
  const open = (changes: Partial<SupportQueueQuery>) => {
    const next = { ...shown, page: 1, ...changes };
    setChosen(next);
    navigation.navigate({
      status: next.status === 'offen' ? null : next.status,
      einordnung: next.bucket === 'alle' ? null : next.bucket,
      seite: next.page === 1 ? null : next.page,
    });
  };
  const hasRows = page !== null && page.entries.length > 0;
  return (
    <SupportQueueFrame
      status={{ value: shown.status, onChange: (status) => open({ status }) }}
      filter={<BucketFilter value={shown.bucket} onChange={(bucket) => open({ bucket })} />}
      results={queueResults(page, query, open)}
      pagination={
        // Without rows there is no page to name: the pager then only shows that a read runs.
        <ListPagePager
          page={hasRows ? query.page : 1}
          total={hasRows ? page.total : 0}
          busy={navigation.busy}
          label="Seiten der Meldungen"
          onPageChange={(next) => open({ page: next })}
        />
      }
    />
  );
}
