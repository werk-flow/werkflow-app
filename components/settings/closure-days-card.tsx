'use client';

import { describeFailure } from '@werkflow/copy/action-messages';
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';

import {
  CLOSURE_FIELDS,
  CLOSURE_GROUP,
  CLOSURE_SUBMIT_LABEL,
  ClosureDayRow,
  ClosureDayRows,
  ClosureDaysFrame,
} from '@/components/settings/time-settings-parts';
import type { FormGroupProps } from '@/components/shared/form-body';
import { useBanner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InlinePending } from '@/components/ui/inline-pending';
import { DatePicker } from '@/components/ui/date-picker';
import { useFormDraft } from '@/hooks/use-form-draft';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useServerAction } from '@/hooks/use-server-action';
import { addClosureDay, removeClosureDay } from '@/lib/org/calendar-actions';
import type { ClosureDay } from '@/lib/personnel/targets';
import { formatBerlin, toLocalDateString } from '@/lib/utils';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

const CLOSURE_ERROR_MESSAGES = {
  not_authorized: 'Du bist nicht berechtigt, Betriebsruhe-Tage zu ändern.',
  invalid_date: 'Bitte gib ein gültiges Datum an.',
  date_in_past:
    'Vergangene Tage können nicht geändert werden – frühere Zeiträume behalten ihre damalige Bedeutung.',
  duplicate_date: 'Für dieses Datum ist bereits Betriebsruhe eingetragen.',
  closure_day_not_found: 'Der Betriebsruhe-Tag wurde nicht gefunden.',
  create_failed: 'Der Betriebsruhe-Tag konnte nicht gespeichert werden.',
  delete_failed: 'Der Betriebsruhe-Tag konnte nicht entfernt werden.',
} satisfies Record<string, string>;

const DATE_FIELD_ID = 'closure-date';

function formatClosureDay(value: string): string {
  return formatBerlin(value, 'weekdayDate');
}

/** The refusals another date answers. */
const DATE_REFUSALS: readonly string[] = ['invalid_date', 'date_in_past', 'duplicate_date'];

function ClosureDayList({
  closureDays,
  canEdit,
  isRemoving,
  onRemove,
}: {
  closureDays: ClosureDay[];
  canEdit: boolean;
  isRemoving: (closureDayId: string) => boolean;
  onRemove: (closureDayId: string) => void;
}) {
  const todayIso = getBusinessTodayIso();
  return (
    <ClosureDayRows>
      {closureDays.map(({ id, closureDate, label }) => {
        const isPast = closureDate < todayIso;
        const date = formatClosureDay(closureDate);
        return (
          <ClosureDayRow
            key={id ?? closureDate}
            date={date}
            label={`${label ?? 'Betriebsruhe'}${isPast ? ' · vergangen' : ''}`}
            action={
              canEdit &&
              !isPast &&
              id && (
                <>
                  <InlinePending active={isRemoving(id)} label="Betriebsruhe-Tag wird entfernt" />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    label={`Betriebsruhe am ${date} entfernen`}
                    pending={isRemoving(id)}
                    onClick={() => onRemove(id)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </>
              )
            }
          />
        );
      })}
    </ClosureDayRows>
  );
}

async function removeClosureDayWithFeedback(
  closureDayId: string,
  showBanner: ReturnType<typeof useBanner>['showBanner'],
): Promise<void> {
  const result = await removeClosureDay(closureDayId);
  if (!result.success) {
    showBanner({
      message: describeFailure(result.error, CLOSURE_ERROR_MESSAGES, CLOSURE_ERROR_MESSAGES.delete_failed),
      variant: 'error',
    });
    return;
  }
  showBanner({
    message: 'Der Betriebsruhe-Tag wurde entfernt.',
    variant: 'success',
  });
}

function NoClosureDays({ canEdit }: { canEdit: boolean }): React.JSX.Element {
  return (
    <EmptyState
      size="compact"
      title="Keine Betriebsruhe-Tage eingetragen."
      reason="Der Betrieb arbeitet an jedem Werktag außer den Feiertagen."
      nextStep={
        canEdit ? 'Trag Betriebsferien und Brückentage unten ein.' : 'Betriebsferien trägt der Admin ein.'
      }
    />
  );
}

const emptyClosureDay = () => ({ closureDate: '', label: '' });

/** The new day the office enters: its fields and the save that adds it. */
function useNewClosureDay() {
  const { showBanner } = useBanner();
  const { draft, edit, saved } = useFormDraft(emptyClosureDay);
  const [dateError, setDateError] = useState<string>();
  const [failure, setFailure] = useState<string | null>(null);
  const { run, isPending } = useServerAction(addClosureDay);

  const refuse = (error: string) => {
    const reason = describeFailure(error, CLOSURE_ERROR_MESSAGES, CLOSURE_ERROR_MESSAGES.create_failed);
    if (!DATE_REFUSALS.includes(error)) return setFailure(reason);
    setDateError(reason);
    focusFirstInvalidField({ [DATE_FIELD_ID]: reason });
  };
  const add = async () => {
    const missingDate = draft.closureDate ? undefined : CLOSURE_ERROR_MESSAGES.invalid_date;
    setDateError(missingDate);
    if (focusFirstInvalidField({ [DATE_FIELD_ID]: missingDate })) return;
    setFailure(null);
    try {
      const result = await run(draft);
      if (!result.success) return refuse(result.error);
      saved(draft, emptyClosureDay());
      // The action's response renders the route with the new day.
      showBanner({ message: 'Der Betriebsruhe-Tag wurde eingetragen.', variant: 'success' });
    } catch {
      setFailure(CLOSURE_ERROR_MESSAGES.create_failed);
    }
  };

  const date = (
    <Field density="form" {...CLOSURE_FIELDS.date} htmlFor={DATE_FIELD_ID} error={dateError}>
      <DatePicker
        ariaLabel="Datum der Betriebsruhe"
        value={draft.closureDate ? new Date(`${draft.closureDate}T00:00:00`) : undefined}
        onChange={(day) => {
          setDateError(undefined);
          edit({ closureDate: day ? toLocalDateString(day) : '' });
        }}
        disabled={isPending}
      />
    </Field>
  );
  const label = (
    <Field density="form" {...CLOSURE_FIELDS.label} htmlFor="closure-label">
      <Input
        placeholder="z. B. Betriebsferien"
        value={draft.label}
        onChange={(event) => edit({ label: event.target.value })}
        disabled={isPending}
      />
    </Field>
  );
  return { date, label, add, failure, isPending };
}

/** The company's days off, which the office adds and removes until they are past. */
export function useClosureDaysGroup({
  closureDays,
  canEdit,
}: {
  closureDays: ClosureDay[];
  canEdit: boolean;
}): FormGroupProps<typeof CLOSURE_GROUP.id> {
  const { showBanner } = useBanner();
  const entry = useNewClosureDay();
  const removing = useBusyIds();

  const remove = async (closureDayId: string) => {
    if (removing.isBusy(closureDayId)) return;
    await removing
      .run(closureDayId, () => removeClosureDayWithFeedback(closureDayId, showBanner))
      .catch(() => {
        showBanner({ message: CLOSURE_ERROR_MESSAGES.delete_failed, variant: 'error' });
      });
  };

  const days =
    closureDays.length === 0 ? (
      <NoClosureDays canEdit={canEdit} />
    ) : (
      <ClosureDayList
        closureDays={closureDays}
        canEdit={canEdit}
        isRemoving={removing.isBusy}
        onRemove={(closureDayId) => void remove(closureDayId)}
      />
    );
  if (!canEdit) return { ...CLOSURE_GROUP, state: { kind: 'read', content: days } };
  return {
    ...CLOSURE_GROUP,
    state: {
      kind: 'ready',
      sections: [{ fields: <ClosureDaysFrame days={days} date={entry.date} label={entry.label} /> }],
      submit: { label: CLOSURE_SUBMIT_LABEL, icon: Plus, pending: entry.isPending },
      error: entry.failure,
      onSubmit: () => void entry.add(),
    },
  };
}
