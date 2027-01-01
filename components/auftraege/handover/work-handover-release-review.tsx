'use client';

import type { ReactNode } from 'react';
import { CheckCircle2, Eye } from 'lucide-react';

import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Marker } from '@/components/ui/marker';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import type { WorkHandoverReview } from './use-work-handover-review';
import type { WorkHandoverActions } from './work-handover-actions';
import { FeedbackText } from './work-handover-feedback';

type WorkHandoverReleaseReviewProps = {
  initialWorkspace: WorkHandoverWorkspace;
  review: WorkHandoverReview;
  actions: WorkHandoverActions;
};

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
function WorkHandoverGateSummary({ review }: Pick<WorkHandoverReleaseReviewProps, 'review'>) {
  const { activeClocks, overrideable } = review;
  const running = activeClocks > 0;
  const open = overrideable.length > 0;
  return (
    <Section
      title="Abschlussprüfungen"
      state={{
        kind: 'ready',
        content: (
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
              {open ? `${overrideable.length} begründbare Ausnahme(n)` : 'Keine offene Ausnahme'}
            </WorkHandoverCheck>
          </div>
        ),
      }}
    />
  );
}

/** The open checks that need an exception, with the field for its reason. */
function WorkHandoverOverrideReason({
  review,
  actions,
}: Pick<WorkHandoverReleaseReviewProps, 'review' | 'actions'>) {
  const { overrideable, attempted, overrideReason, setOverrideReason } = review;
  const { releaseErrors } = actions;
  return (
    <Section
      title="Offene Prüfpunkte"
      count={overrideable.length}
      state={{
        kind: 'ready',
        content: (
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
              error={attempted === 'release' ? releaseErrors['handover-override-reason'] : undefined}
            >
              <Textarea
                value={overrideReason}
                onChange={(event) => setOverrideReason(event.target.value)}
                placeholder="Warum kann die kaufmännische Prüfung trotzdem beginnen?"
              />
            </Field>
          </div>
        ),
      }}
    />
  );
}

/** What the reviewer should know without having to act on it: the warnings and what nobody assessed. */
function WorkHandoverHints({ review }: Pick<WorkHandoverReleaseReviewProps, 'review'>) {
  const { warnings, unassessed } = review;
  // Hidden while empty: a review without a warning has nothing to point out.
  if (warnings.length === 0 && unassessed.length === 0) return null;
  return (
    <Section
      title="Hinweise"
      state={{
        kind: 'ready',
        content: (
          <ul className="divide-y text-action text-muted-foreground">
            {warnings.map((warning) => (
              <li key={warning} className="py-2">
                {warning}
              </li>
            ))}
            {unassessed.length > 0 && (
              <li className="py-2">Nicht automatisch bewertet: {unassessed.join(', ')}.</li>
            )}
          </ul>
        ),
      }}
    />
  );
}

/** The handover note, then preview and release of the saved selection. */
function WorkHandoverRelease({ initialWorkspace, review, actions }: WorkHandoverReleaseReviewProps) {
  const { activeClocks, attempted, reason, setReason, preview, packageVersion, canPreview } = review;
  const { selectedKeys, isBusy, anyBusy, feedbackFor } = review;
  const { releaseErrors, createPreview, release } = actions;
  return (
    <Section
      title="Freigabe"
      state={{
        kind: 'ready',
        content: (
          <div className="grid gap-4">
            <Field
              label="Übergabevermerk"
              htmlFor="handover-reason"
              required
              error={attempted === 'release' ? releaseErrors['handover-reason'] : undefined}
            >
              <Textarea value={reason} onChange={(event) => setReason(event.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button
                pending={isBusy('preview')}
                type="button"
                variant="outline"
                onClick={createPreview}
                disabled={anyBusy || !canPreview || activeClocks > 0}
              >
                <Eye />
                Vorschau öffnen
              </Button>
              <Button
                pending={isBusy('release')}
                type="button"
                onClick={release}
                disabled={
                  anyBusy || !preview || preview.packageVersion !== packageVersion || activeClocks > 0
                }
              >
                <CheckCircle2 />
                Freigeben und übergeben
              </Button>
            </div>
            <FeedbackText feedback={feedbackFor('preview')} />
            {selectedKeys.length === 0 && initialWorkspace.availableSources.length > 0 && (
              <p className="text-action text-muted-foreground">
                Wähle oben mindestens einen Inhalt aus. Dann öffnest du die Vorschau und gibst frei.
              </p>
            )}
          </div>
        ),
      }}
    />
  );
}

/** Closing checks, exception and handover reasons, preview and release of the saved selection. */
export function WorkHandoverReleaseReview(props: WorkHandoverReleaseReviewProps) {
  const { review, actions } = props;
  return (
    <div className="grid gap-6">
      <WorkHandoverGateSummary review={review} />
      {review.overrideable.length > 0 && <WorkHandoverOverrideReason review={review} actions={actions} />}
      <WorkHandoverHints review={review} />
      <WorkHandoverRelease {...props} />
    </div>
  );
}
