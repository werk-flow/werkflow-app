'use client';

import { useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useServerAction } from '@/hooks/use-server-action';
import type { CustomerActions } from '@/lib/photo-cases/customer-client';
import { describeCodeFailure } from '@/lib/photo-cases/customer-messages';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

const CODE_FIELD = 'photo-code';

/** The code the office read out. It yields a link, which takes its place in the address, so a reload keeps it. */
export function CodeForm({ redeem }: { redeem: CustomerActions['redeem'] }) {
  const [code, setCode] = useState('');
  // The link follows from code and key, so a repeat after a lost answer yields the same one.
  const [attemptKey] = useState(() => crypto.randomUUID());
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction(redeem);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const fieldError = code.trim() ? undefined : 'Bitte geben Sie den Code ein.';
    setMissing(Boolean(fieldError));
    if (focusFirstInvalidField({ [CODE_FIELD]: fieldError })) return;
    setError(null);
    const answer = await run(code, attemptKey);
    if (answer.success) window.location.replace(`#${answer.token}`);
    else setError(describeCodeFailure(answer.error));
  };
  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      <Field
        density="form"
        label="Code"
        htmlFor={CODE_FIELD}
        description="8 Zeichen, so wie Ihr Betrieb sie Ihnen durchgegeben hat."
        error={missing && !code.trim() ? 'Bitte geben Sie den Code ein.' : undefined}
      >
        <Input
          value={code}
          maxLength={19}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          disabled={isPending}
          onChange={(event) => setCode(event.target.value)}
        />
      </Field>
      <ErrorText>{error}</ErrorText>
      <Button type="submit" size="form-submit" pending={isPending}>
        Weiter
      </Button>
    </form>
  );
}
