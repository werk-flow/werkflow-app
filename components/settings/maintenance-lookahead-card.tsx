'use client';

import { useState } from 'react';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { Input } from '@/components/ui/input';
import { ErrorText } from '@/components/ui/error-text';
import { useFormDraft } from '@/hooks/use-form-draft';
import { useServerAction } from '@/hooks/use-server-action';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { describeFailure } from '@/lib/action-messages';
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
  // Another session's value replaces the field only while it holds no own edit and no save runs:
  // the save's answer settles the field against what it sent.
  if (receivedDays !== days) {
    setReceivedDays(days);
    if (!form.edited && !isPending) {
      form.saved(form.draft, { value: String(days) });
      setFieldError(undefined);
    }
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
      <MaintenanceLookaheadHeader pending={isPending} />
      <form onSubmit={submit}>
        <CardContent className="space-y-3 pb-6">
          <Field
            label="Fällige Wartungen anzeigen"
            htmlFor={FIELD_ID}
            error={fieldError}
            description="Tage im Voraus, von 1 bis 90. Überfällige Wartungen bleiben sichtbar."
          >
            <Input
              id={FIELD_ID}
              inputMode="numeric"
              value={value}
              onChange={(event) => form.edit({ value: event.target.value })}
            />
          </Field>
          <ErrorText>{saveError}</ErrorText>
        </CardContent>
        <CardFooter className="border-t">
          <Button type="submit" disabled={isPending}>
            {isPending ? 'Speichert…' : 'Wartungsvorlauf speichern'}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

function MaintenanceLookaheadHeader({ pending }: { pending: boolean }) {
  return (
    <CardHeader>
      <CardTitle className="flex items-center gap-2">
        Fällige Wartungen
        <InlinePending active={pending} label="Wartungsvorlauf wird gespeichert" />
      </CardTitle>
      <CardDescription>
        Lege fest, wie früh offene Wartungen in Aufgaben erscheinen. Die Auswahl gilt für deine ganze
        Organisation.
      </CardDescription>
    </CardHeader>
  );
}
