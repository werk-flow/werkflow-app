'use client';

import { useState } from 'react';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { Input } from '@/components/ui/input';
import { ErrorText } from '@/components/ui/error-text';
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
  const [savedDays, setSavedDays] = useState(days);
  const [value, setValue] = useState(String(days));
  const [dirty, setDirty] = useState(false);
  const [fieldError, setFieldError] = useState<string>();
  const [saveError, setSaveError] = useState<string>();
  if (receivedDays !== days) {
    setReceivedDays(days);
    setSavedDays(days);
    if (!dirty) {
      setValue(String(days));
      setFieldError(undefined);
    }
  }
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(updateMaintenanceLookahead);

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
    try {
      const result = await run({ organizationId, days: parsedDays });
      if (!result.success) {
        setSaveError(describeFailure(result.error, {}, SAVE_ERROR));
        return;
      }
      setValue(String(result.days));
      setSavedDays(result.days);
      setDirty(false);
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
              onChange={(event) => {
                setValue(event.target.value);
                setDirty(event.target.value !== String(savedDays));
              }}
              disabled={isPending}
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
