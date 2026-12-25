'use client';

import { Field } from '@/components/ui/field';
import { Marker } from '@/components/ui/marker';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { WorkHandoverReview } from './use-work-handover-review';
import type { WorkHandoverParts, WorkHandoverSection } from './work-handover-actions';

/** The hard check on running clocks and the count of exceptions that need a reason. */
export function gateSection({ activeClocks, overrideable }: WorkHandoverReview): WorkHandoverSection {
  return {
    id: 'pruefungen',
    title: 'Abschlussprüfungen',
    state: {
      kind: 'ready',
      content: (
        <div className="grid gap-2.5 sm:grid-cols-2">
          <Marker {...(activeClocks > 0 ? { family: 'problem' } : { name: 'fulfilled' })} wrap>
            <span>
              Harte Prüfung{' '}
              <span
                className={cn(
                  'ml-0.5 font-normal',
                  activeClocks > 0 ? 'text-destructive' : 'text-muted-foreground',
                )}
              >
                {activeClocks === 1
                  ? 'Eine laufende Zeiterfassung'
                  : activeClocks > 1
                    ? `${activeClocks} laufende Zeiterfassungen`
                    : 'Keine laufende Zeiterfassung'}
              </span>
            </span>
          </Marker>
          <Marker name={overrideable.length > 0 ? 'review' : 'fulfilled'} wrap>
            <span>
              Prüfpunkte{' '}
              <span
                className={cn('ml-0.5 font-normal', overrideable.length === 0 && 'text-muted-foreground')}
              >
                {overrideable.length === 0
                  ? 'Keine offene Ausnahme'
                  : overrideable.length === 1
                    ? '1 Ausnahme zu begründen'
                    : `${overrideable.length} Ausnahmen zu begründen`}
              </span>
            </span>
          </Marker>
        </div>
      ),
    },
  };
}

/** The open checks that need an exception, with the field for its reason. */
export function overrideSection({ review, actions }: WorkHandoverParts): WorkHandoverSection {
  const { overrideable, attempted, overrideReason, setOverrideReason } = review;
  const { releaseErrors } = actions;
  return {
    id: 'ausnahmen',
    title: 'Offene Prüfpunkte',
    count: overrideable.length,
    state: {
      kind: 'ready',
      content: (
        <div className="grid gap-4">
          <ul className="grid gap-2.5">
            {overrideable.map((gate) => (
              <li key={gate.key}>
                <Marker name="review" wrap>
                  <span>
                    {gate.label}: {gate.count}
                  </span>
                </Marker>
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
    },
  };
}

/** What the reviewer should know without having to act on it: the warnings and what nobody assessed. */
export function hintSection({ warnings, unassessed }: WorkHandoverReview): WorkHandoverSection {
  return {
    id: 'hinweise',
    title: 'Hinweise',
    state: {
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
    },
  };
}

/** The note every release carries. */
export function noteSection({ review, actions }: WorkHandoverParts): WorkHandoverSection {
  const { attempted, reason, setReason } = review;
  return {
    id: 'freigabe',
    title: 'Freigabe',
    state: {
      kind: 'ready',
      content: (
        <Field
          label="Übergabevermerk"
          htmlFor="handover-reason"
          required
          error={attempted === 'release' ? actions.releaseErrors['handover-reason'] : undefined}
        >
          <Textarea value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
      ),
    },
  };
}
