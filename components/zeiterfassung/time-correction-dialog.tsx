'use client';

import { useOrganization } from '@/components/organization/organization-context';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { ErrorText } from '@/components/ui/error-text';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { ClosedTimePeriod } from '@/lib/time-tracking/closed-period-dates';
import {
  entrySourceVersion,
  type HistoryWindow,
  type SplitInterval,
} from '@/lib/time-corrections/entry-source';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { TimeCorrectionDialogFields, TimeCorrectionLoadingFields } from './time-correction-dialog-fields';
import { useTimeCorrectionDialogForm, type FiledTimeCorrection } from './use-time-correction-dialog';

type CorrectionDialogProps = {
  organizationId: string;
  entry?: TimeEntry | undefined;
  /** The latest history read. Null when the source disappeared, omitted outside history. */
  latestEntry?: TimeEntry | null | undefined;
  history?: HistoryWindow | undefined;
  interval?: SplitInterval | null | undefined;
  /** The request is filed; it reports the kind, since the person may change it in the form. */
  onSubmitted?: (filed: FiledTimeCorrection) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The organization's closed periods: a time in one is marked before the request. */
  closedPeriods: readonly ClosedTimePeriod[];
  /** The entry is a boundary corrected on its own: only its time changes, so no kind is chosen. */
  timeOnly?: boolean | undefined;
};

// A read already in flight can commit after the dialog opens.
function historySourceError(entry: TimeEntry | undefined, latest: TimeEntry | null | undefined) {
  if (!entry || latest === undefined) return null;
  if (latest?.pendingCorrectionRequestId)
    return 'Für diese Zeit wird schon eine Korrektur geprüft. Warte auf die Entscheidung.';
  if (!latest || latest.status !== 'approved' || entrySourceVersion(latest) !== entrySourceVersion(entry))
    return 'Der Eintrag hat sich geändert. Prüfe den Verlauf und öffne die Korrektur erneut.';
  return null;
}

export function TimeCorrectionDialog(props: CorrectionDialogProps) {
  const { entry, latestEntry, interval, timeOnly = false } = props;
  const { activeOrg } = useOrganization();
  const isOffice = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  const form = useTimeCorrectionDialogForm({
    organizationId: props.organizationId,
    entry,
    history: props.history,
    interval,
    onSubmitted: props.onSubmitted,
    open: props.open,
    onOpenChange: props.onOpenChange,
    closedPeriods: props.closedPeriods,
  });
  // A refresh of the history can name the request being sent: the form waits for its own answer first.
  const sourceError = form.submitting ? null : historySourceError(entry, latestEntry);
  const choosesKind = entry !== undefined && !timeOnly;

  return (
    <DialogLayout
      open={props.open}
      onOpenChange={props.onOpenChange}
      size="xl"
      title="Zeitkorrektur"
      // The sentence about other people's time applies to Admin and Büro only.
      description={
        isOffice
          ? 'Eigene Änderungen gehen zur Prüfung. Freigabeberechtigte können Zeiten anderer Personen direkt korrigieren.'
          : 'Deine Änderung geht zur Prüfung.'
      }
      state={
        sourceError
          ? {
              kind: 'ready',
              content: <ErrorText>{sourceError}</ErrorText>,
              secondaryActions: [{ label: 'Abbrechen', onClick: () => props.onOpenChange(false) }],
            }
          : {
              kind: 'form',
              form:
                form.loadingOptions || !form.options
                  ? {
                      kind: 'loading',
                      sections: [
                        {
                          fields: (
                            <TimeCorrectionLoadingFields
                              addsTime={!entry}
                              choosesKind={choosesKind}
                              isOffice={isOffice}
                            />
                          ),
                        },
                      ],
                      submit: { label: 'Speichern' },
                    }
                  : {
                      kind: 'ready',
                      sections: [
                        {
                          fields: (
                            <TimeCorrectionDialogFields
                              entry={entry}
                              interval={interval}
                              form={form}
                              choosesKind={choosesKind}
                            />
                          ),
                        },
                      ],
                      onSubmit: () => void form.submit(),
                      submit: { label: 'Speichern', pending: form.submitting },
                      error: form.submitError,
                    },
            }
      }
    />
  );
}
