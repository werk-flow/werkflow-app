'use client';

import type { ReactElement } from 'react';
import { FilePenLine } from 'lucide-react';

import { Section } from '@/components/shared/section';
import { Label } from '@/components/ui/label';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import { ListRow } from '@/components/ui/list-row';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import type { WorkHandoverReview } from './use-work-handover-review';
import type { WorkHandoverActions } from './work-handover-actions';
import { FeedbackText } from './work-handover-feedback';

type WorkHandoverSourceSelectionProps = {
  initialWorkspace: WorkHandoverWorkspace;
  nextStep: ReactElement;
  review: WorkHandoverReview;
  actions: WorkHandoverActions;
};

/** The approved contents as a checklist; the whole label toggles its row. */
function WorkHandoverSourceList({
  sources,
  review,
}: {
  sources: WorkHandoverWorkspace['availableSources'];
  review: WorkHandoverReview;
}) {
  const { selectedKeySet, setSelectedKeys, setDirty, setPreview } = review;
  return (
    <div className="divide-y">
      {sources.map((source) => {
        const inputId = `handover-source-${source.key.replace(/[^a-zA-Z0-9]/g, '-')}`;
        return (
          <ListRow key={source.key} variant="record" className="flex items-start gap-3">
            <ListCheckbox
              id={inputId}
              checked={selectedKeySet.has(source.key)}
              onCheckedChange={(checked) => {
                setSelectedKeys((current) =>
                  checked ? [...current, source.key] : current.filter((key) => key !== source.key),
                );
                setDirty(true);
                setPreview(null);
              }}
            />
            <Label
              htmlFor={inputId}
              className="min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 leading-5 wrap-anywhere"
            >
              <span className="font-semibold">{source.label}</span>
              <span className="text-action font-normal text-muted-foreground">{source.description}</span>
            </Label>
          </ListRow>
        );
      })}
    </div>
  );
}

/** Saved contents that no longer count. Saving drops them, so the reviewer hears of it first. */
export function WorkHandoverStaleSources({ count }: { count: number }): ReactElement {
  return (
    <p className="rounded-md border border-warning-line bg-warning-soft p-3 text-sm text-warning-soft-foreground">
      {count === 1
        ? 'Eine gespeicherte Quelle ist nicht mehr aktuell und wird beim nächsten Speichern entfernt.'
        : `${count} gespeicherte Quellen sind nicht mehr aktuell und werden beim nächsten Speichern entfernt.`}
    </p>
  );
}

/** What the next release contains, with the draft's own save beside the heading. */
export function WorkHandoverSourceSelection({
  initialWorkspace,
  nextStep,
  review,
  actions,
}: WorkHandoverSourceSelectionProps) {
  const { selectedKeys, isBusy, anyBusy, feedbackFor } = review;
  const { availableSources, staleSourceCount } = initialWorkspace;
  const hasSources = availableSources.length > 0;
  return (
    <Section
      title="Inhalte der nächsten Freigabe"
      note="Arbeitsnachweise sind intern freigegeben. Dokumente müssen für das Kundenpaket bewusst ausgewählt werden."
      {...(hasSources && { count: availableSources.length })}
      {...((hasSources || staleSourceCount > 0) && {
        actions: [
          {
            label: 'Entwurf speichern',
            icon: FilePenLine,
            outline: true as const,
            onClick: actions.saveDraft,
            pending: isBusy('draft'),
            disabled: anyBusy,
          },
        ],
      })}
      state={{
        kind: 'ready',
        content: (
          <>
            <FeedbackText feedback={feedbackFor('draft')} />
            {hasSources ? <WorkHandoverSourceList sources={availableSources} review={review} /> : nextStep}
            {hasSources && selectedKeys.length === 0 && (
              <p className="mt-3 text-action text-muted-foreground">
                Wähle oben mindestens einen Inhalt aus. Dann öffnest du die Vorschau und gibst frei.
              </p>
            )}
          </>
        ),
      }}
    />
  );
}
