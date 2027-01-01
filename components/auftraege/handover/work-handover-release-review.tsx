'use client';

import type { ReactElement, ReactNode } from 'react';

import { section, type RecordGroups } from '@/components/shared/record-groups';
import { Field } from '@/components/ui/field';
import { Marker } from '@/components/ui/marker';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { WorkHandoverReview } from './use-work-handover-review';
import type { WorkHandoverActions } from './work-handover-actions';

type ReviewProps = { review: WorkHandoverReview; actions: WorkHandoverActions };

/** One closing check: whether it holds, and what was found. */
function WorkHandoverCheck({
  marker,
  title,
  tone,
  children,
}: {
  marker: { name: 'fulfilled' | 'review' } | { family: 'problem' };
  title: string;
  tone?: string | false;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start gap-x-2 text-action">
      <Marker {...marker} wrap>
        {title}
      </Marker>
      <span className={cn('grow text-right sm:flex-none sm:text-left', tone || 'text-muted-foreground')}>
        {children}
      </span>
    </div>
  );
}

/** The hard check on running clocks and the count of exceptions that need a reason. */
function WorkHandoverChecks({ review }: Pick<ReviewProps, 'review'>) {
  const { activeClocks, overrideable } = review;
  const running = activeClocks > 0;
  const open = overrideable.length > 0;
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      <WorkHandoverCheck
        marker={running ? { family: 'problem' } : { name: 'fulfilled' }}
        title="Harte Prüfung"
        tone={running && 'text-destructive'}
      >
        {activeClocks === 1
          ? 'Eine laufende Zeiterfassung'
          : running
            ? `${activeClocks} laufende Zeiterfassungen`
            : 'Keine laufende Zeiterfassung'}
      </WorkHandoverCheck>
      <WorkHandoverCheck
        marker={{ name: open ? 'review' : 'fulfilled' }}
        title="Prüfpunkte"
        tone={open && 'text-foreground'}
      >
        {overrideable.length === 1
          ? '1 begründbare Ausnahme'
          : open
            ? `${overrideable.length} begründbare Ausnahmen`
            : 'Keine offene Ausnahme'}
      </WorkHandoverCheck>
    </div>
  );
}

/** The open checks that need an exception, with the field for its reason. */
function WorkHandoverOverrideReason({ review, actions }: ReviewProps) {
  const { overrideable, attempted, overrideReason, setOverrideReason } = review;
  return (
    <div className="grid gap-4">
      <ul className="space-y-1 rounded-lg bg-warning-soft p-4 text-sm tabular-nums text-warning-soft-foreground">
        {overrideable.map((gate) => (
          <li key={gate.key}>
            {gate.label}: {gate.count}
          </li>
        ))}
      </ul>
      <Field
        label="Begründung der Ausnahme"
        htmlFor="handover-override-reason"
        required
        error={attempted === 'release' ? actions.releaseErrors['handover-override-reason'] : undefined}
      >
        <Textarea
          value={overrideReason}
          onChange={(event) => setOverrideReason(event.target.value)}
          placeholder="Warum kann die kaufmännische Prüfung trotzdem beginnen?"
        />
      </Field>
    </div>
  );
}

/** The note the office receives with the release. */
function WorkHandoverReleaseNote({ review, actions }: ReviewProps) {
  const { attempted, reason, setReason } = review;
  return (
    <Field
      label="Übergabevermerk"
      htmlFor="handover-reason"
      required
      error={attempted === 'release' ? actions.releaseErrors['handover-reason'] : undefined}
    >
      <Textarea value={reason} onChange={(event) => setReason(event.target.value)} />
    </Field>
  );
}

/** What stands between the reviewer and the release: closing checks, contents, exception and note. */
export function releaseReviewSections(
  { review, actions }: ReviewProps,
  sourceSelection: ReactElement,
): NonNullable<RecordGroups['main']> {
  const { overrideable } = review;
  return [
    section('abschlusspruefungen', 'Abschlussprüfungen', <WorkHandoverChecks review={review} />),
    { id: 'inhalte', region: sourceSelection },
    ...(overrideable.length > 0
      ? [
          section(
            'pruefpunkte',
            'Offene Prüfpunkte',
            <WorkHandoverOverrideReason review={review} actions={actions} />,
            { count: overrideable.length },
          ),
        ]
      : []),
    section('freigabe', 'Freigabe', <WorkHandoverReleaseNote review={review} actions={actions} />),
  ];
}

/**
 * What the reviewer should know without having to act on it: the warnings and what nobody assessed.
 * Nothing while empty: a review without a warning has nothing to point out.
 */
export function releaseReviewHints({
  warnings,
  unassessed,
}: Pick<WorkHandoverReview, 'warnings' | 'unassessed'>): NonNullable<RecordGroups['main']> {
  if (warnings.length === 0 && unassessed.length === 0) return [];
  return [
    section(
      'hinweise',
      'Hinweise',
      <ul className="divide-y text-action text-muted-foreground">
        {warnings.map((warning) => (
          <li key={warning} className="py-2">
            {warning}
          </li>
        ))}
        {unassessed.length > 0 && (
          <li className="py-2">Nicht automatisch bewertet: {unassessed.join(', ')}.</li>
        )}
      </ul>,
    ),
  ];
}
