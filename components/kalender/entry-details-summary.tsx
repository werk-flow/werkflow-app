'use client';

import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';

import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { EntryFact } from '@/components/zeiterfassung/entry-facts';
import { cn } from '@/lib/utils';
import { formatDuration } from '@/lib/time-tracking/helpers';
import type { EntryDetailsResolvedJob } from './use-entry-details-resolved-job';

/** A name that opens its page and closes the dialog. Without a page it is plain text. */
function LinkedName({
  href,
  isPending,
  onNavigate,
  children,
}: {
  href: string | null;
  isPending: boolean;
  onNavigate: () => void;
  children: string;
}) {
  if (!href) return children;
  return (
    <Link
      href={href}
      prefetch={false}
      onNavigate={(event) => {
        // The dialog stays until the answer, as for its cross: a refusal would show nowhere else.
        if (isPending) event.preventDefault();
        else onNavigate();
      }}
      className={cn(
        'press-link field-worker-link rounded-sm font-medium text-primary-text hover:underline focus-control',
        PRESS_FEEDBACK_CLASS,
        FIELD_WORKER_TARGET_CLASS,
      )}
    >
      <span>
        {children} <ArrowUpRight aria-hidden className="inline size-3.5" />
      </span>
    </Link>
  );
}

type EntryDetailsSummaryProps = {
  employeeName: string | null;
  employeeDetailUrl: string | null;
  resolvedJob: EntryDetailsResolvedJob | null;
  jobDetailUrl: string | null;
  isOrphan: boolean;
  isActiveBlock: boolean;
  totalWorkMinutes: number | null;
  isPending: boolean;
  /** A link of the summary opens its page: the dialog closes. */
  onNavigate: () => void;
};

/** Who worked on what, and the net work time of the opened block. */
export function EntryDetailsSummary({
  employeeName,
  employeeDetailUrl,
  resolvedJob,
  jobDetailUrl,
  isOrphan,
  isActiveBlock,
  totalWorkMinutes,
  isPending,
  onNavigate,
}: EntryDetailsSummaryProps) {
  return (
    <>
      {employeeName && (
        <EntryFact label="Mitarbeiter">
          <LinkedName href={employeeDetailUrl} isPending={isPending} onNavigate={onNavigate}>
            {employeeName}
          </LinkedName>
        </EntryFact>
      )}
      {resolvedJob && (
        <EntryFact label="Auftrag">
          <LinkedName href={jobDetailUrl} isPending={isPending} onNavigate={onNavigate}>
            {resolvedJob.title}
          </LinkedName>
        </EntryFact>
      )}
      {!isOrphan && totalWorkMinutes !== null && (
        <EntryFact
          label="Arbeitszeit gesamt"
          strong
          notes={['Bezieht sich nur auf diesen geöffneten Arbeitsblock, nicht auf den gesamten Tag.']}
        >
          <span className={isActiveBlock ? 'animate-live' : undefined}>
            {formatDuration(totalWorkMinutes)}
          </span>
        </EntryFact>
      )}
    </>
  );
}
