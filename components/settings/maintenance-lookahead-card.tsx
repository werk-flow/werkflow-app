'use client';

import { useState } from 'react';
import { LOOKAHEAD_GROUP, LOOKAHEAD_SUBMIT } from '@/components/settings/jobs-projects-parts';
import { SETTINGS_FIELDS } from '@/components/settings/settings-card-texts';
import { useGroupRead } from '@/components/settings/use-group-read';
import type { FormGroupProps } from '@/components/shared/form-body';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useFormDraft } from '@/hooks/use-form-draft';
import { useServerAction } from '@/hooks/use-server-action';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { describeFailure } from '@werkflow/copy/action-messages';
import { updateMaintenanceLookahead } from '@/lib/maintenance/settings-actions';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { parseWholeNumberInput } from '@/lib/ui/decimal';

const FIELD_ID = 'maintenance-lookahead-days';
const SAVE_ERROR = 'Der Wartungsvorlauf konnte nicht gespeichert werden. Versuche es erneut.';

/** How early the company's open maintenance shows, for its admins. `days` is null when the read failed. */
export function useLookaheadGroup(
  organizationId: string,
  days: number | null,
): FormGroupProps<typeof LOOKAHEAD_GROUP.id> {
  useRealtimeRouterRefresh({ tables: ['organization_settings'] });
  const { shown, stale } = useGroupRead(days);
  const [receivedDays, setReceivedDays] = useState(shown);
  const form = useFormDraft(() => ({ value: shown === null ? '' : String(shown) }));
  const { value } = form.draft;
  const [fieldError, setFieldError] = useState<string>();
  const [saveError, setSaveError] = useState<string>();
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(updateMaintenanceLookahead);
  // Another session's value: an untouched field shows it, an edited one keeps the edit.
  if (receivedDays !== shown) {
    setReceivedDays(shown);
    if (!form.edited) setFieldError(undefined);
    form.adopt({ value: String(shown) });
  }

  const submit = async () => {
    const parsedDays = parseWholeNumberInput(value, 1, 90);
    if (parsedDays === null) {
      const message = 'Gib eine ganze Zahl zwischen 1 und 90 ein.';
      setFieldError(message);
      focusFirstInvalidField({ [FIELD_ID]: message });
      return;
    }
    setFieldError(undefined);
    setSaveError(undefined);
    const sent = form.draft;
    try {
      const result = await run({ organizationId, days: parsedDays });
      if (!result.success) {
        setSaveError(describeFailure(result.error, {}, SAVE_ERROR));
        return;
      }
      form.saved(sent, { value: String(result.days) });
      showBanner({ message: 'Der Wartungsvorlauf wurde gespeichert.', variant: 'success' });
    } catch {
      setSaveError(SAVE_ERROR);
    }
  };

  if (shown === null)
    return {
      ...LOOKAHEAD_GROUP,
      state: { kind: 'failed', message: 'Wartungsvorlauf konnte nicht geladen werden' },
    };
  const fields = (
    <Field
      density="form"
      label={SETTINGS_FIELDS.maintenanceLookahead.label}
      description={SETTINGS_FIELDS.maintenanceLookahead.description}
      htmlFor={FIELD_ID}
      error={fieldError}
    >
      <Input
        id={FIELD_ID}
        inputMode="numeric"
        value={value}
        onChange={(event) => form.edit({ value: event.target.value })}
      />
    </Field>
  );
  return {
    ...LOOKAHEAD_GROUP,
    stale,
    state: {
      kind: 'ready',
      sections: [{ fields }],
      submit: { ...LOOKAHEAD_SUBMIT, pending: isPending, pendingLabel: 'Speichert…' },
      error: saveError ?? null,
      onSubmit: () => void submit(),
    },
  };
}
