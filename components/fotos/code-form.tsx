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
const MISSING = 'Bitte geben Sie den Code ein.';

/** The code the office read out. It yields a link, which takes its place in the address, so a reload keeps it. */
export function CodeForm({ redeem }: { redeem: CustomerActions['redeem'] }) {
  const [code, setCode] = useState('');
  // The link follows from code and key, so a repeat after a lost answer yields the same one.
  const [attemptKey] = useState(() => crypto.randomUUID());
  const [missing, setMissing] = useState(false);
  /** Why this very code was refused. It stands at the field until the customer changes the code. */
  const [refusal, setRefusal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction(redeem);
  const fieldError = missing && !code.trim() ? MISSING : refusal;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const isMissing = !code.trim();
    setMissing(isMissing);
    if (focusFirstInvalidField({ [CODE_FIELD]: isMissing ? MISSING : undefined })) return;
    setError(null);
    setRefusal(null);
    const answer = await run(code, attemptKey);
    if (answer.success) window.location.replace(`#${answer.token}`);
    else if (answer.error === 'photo_link_invalid') {
      const refused = describeCodeFailure(answer.error);
      setRefusal(refused);
      focusFirstInvalidField({ [CODE_FIELD]: refused });
    } else setError(describeCodeFailure(answer.error));
  };
  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      <Field
        density="form"
        label="Code"
        htmlFor={CODE_FIELD}
        // The sentence that says what is wrong stands directly under the field.
        description={fieldError ? undefined : '8 Zeichen, so wie Ihr Betrieb sie Ihnen durchgegeben hat.'}
        error={fieldError}
      >
        <Input
          value={code}
          maxLength={19}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          // Read-only instead of disabled: the field keeps the focus, for a code that is refused.
          readOnly={isPending}
          onChange={(event) => {
            setCode(event.target.value);
            setRefusal(null);
          }}
        />
      </Field>
      <ErrorText>{error}</ErrorText>
      <Button type="submit" size="form-submit" pending={isPending}>
        Weiter
      </Button>
    </form>
  );
}
