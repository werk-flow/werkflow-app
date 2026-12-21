'use client';

import { useState } from 'react';
import { MaintenanceLookaheadBody } from '@/components/settings/jobs-projects-parts';
import { SettingsCardHeading } from '@/components/settings/settings-card-heading';
import { SETTINGS_CARDS, SETTINGS_FIELDS } from '@/components/settings/settings-card-texts';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { Input } from '@/components/ui/input';
import { ErrorText } from '@/components/ui/error-text';
import { useFormDraft } from '@/hooks/use-form-draft';
import { useServerAction } from '@/hooks/use-server-action';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { describeFailure } from '@werkflow/copy/action-messages';
import { updateMaintenanceLookahead } from '@/lib/maintenance/settings-actions';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { parseWholeNumberInput } from '@/lib/ui/decimal';

const FIELD_ID = 'maintenance-lookahead-days';
const SAVE_ERROR = 'Der Wartungsvorlauf konnte nicht gespeichert werden. Versuche es erneut.';

export function MaintenanceLookaheadCard({ organizationId, days }: { organizationId: string; days: number }) {
  useRealtimeRouterRefresh({ tables: ['organization_settings'] });
  const [receivedDays, setReceivedDays] = useState(days);
  const form = useFormDraft(() => ({ value: String(days) }));
  const { value } = form.draft;
  const [fieldError, setFieldError] = useState<string>();
  const [saveError, setSaveError] = useState<string>();
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(updateMaintenanceLookahead);
  // Another session's value: an untouched field shows it, an edited one keeps the edit.
  if (receivedDays !== days) {
    setReceivedDays(days);
    if (!form.edited) setFieldError(undefined);
    form.adopt({ value: String(days) });
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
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

  return (
    <Card>
      <SettingsCardHeading
        {...SETTINGS_CARDS.maintenanceLookahead}
        pending={<InlinePending active={isPending} label="Wartungsvorlauf wird gespeichert" />}
      />
      <form onSubmit={submit}>
        <MaintenanceLookaheadBody
          submit={
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Speichert…' : 'Wartungsvorlauf speichern'}
            </Button>
          }
        >
          <Field {...SETTINGS_FIELDS.maintenanceLookahead} htmlFor={FIELD_ID} error={fieldError}>
            <Input
              id={FIELD_ID}
              inputMode="numeric"
              value={value}
              onChange={(event) => form.edit({ value: event.target.value })}
            />
          </Field>
          <ErrorText>{saveError}</ErrorText>
        </MaintenanceLookaheadBody>
      </form>
    </Card>
  );
}
