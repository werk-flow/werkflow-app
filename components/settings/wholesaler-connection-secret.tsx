'use client';

import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { PasswordInput } from '@/components/ui/password-input';
import type { StoredSecret } from '@/lib/wholesaler-access/connection-input';
import { formatGermanDate } from '@/lib/utils';
import { ReplacedSecret, StoredValue } from './wholesaler-connection-parts';

/** What the form does with one write-only secret on save. */
export type SecretDraft = { kind: 'keep' } | { kind: 'set'; value: string } | { kind: 'remove' };

type SecretFieldProps = {
  id: string;
  text: { label: string; description: string };
  stored: StoredSecret | null;
  draft: SecretDraft;
  onDraftChange: (draft: SecretDraft) => void;
  removable: boolean;
  error: string | undefined;
  disabled: boolean;
};

/**
 * One write-only secret: its stored date and author, never its value. „Ersetzen“
 * opens an empty field; „Entfernen“ (optional secrets only) clears it on save.
 */
export function WholesalerSecretField(props: SecretFieldProps) {
  const focusOnShowRef = useRef(false);
  if (!props.stored || props.draft.kind === 'set')
    return <SecretInput secret={props} focusOnShowRef={focusOnShowRef} />;
  return (
    <StoredSecretRow
      secret={props}
      stored={props.stored}
      onReplace={() => {
        // The button leaves with the click; the empty field takes the focus.
        focusOnShowRef.current = true;
        props.onDraftChange({ kind: 'set', value: '' });
      }}
    />
  );
}

function SecretInput({
  secret: { id, text, stored, draft, onDraftChange, error, disabled },
  focusOnShowRef,
}: {
  secret: SecretFieldProps;
  focusOnShowRef: React.RefObject<boolean>;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusOnShowRef.current) return;
    focusOnShowRef.current = false;
    input.current?.focus();
  }, [focusOnShowRef]);
  const field = (
    <PasswordInput
      ref={input}
      id={id}
      autoComplete="new-password"
      value={draft.kind === 'set' ? draft.value : ''}
      onChange={(event) =>
        onDraftChange(
          event.target.value === '' && !stored
            ? { kind: 'keep' }
            : { kind: 'set', value: event.target.value },
        )
      }
      disabled={disabled}
    />
  );
  return (
    <Field density="form" label={text.label} htmlFor={id} description={text.description} error={error}>
      {stored ? (
        <ReplacedSecret
          input={field}
          back={
            <Button
              type="button"
              variant="outline"
              onClick={() => onDraftChange({ kind: 'keep' })}
              disabled={disabled}
            >
              Nicht ersetzen
            </Button>
          }
        />
      ) : (
        field
      )}
    </Field>
  );
}

function StoredSecretRow({
  secret: { text, draft, onDraftChange, removable, disabled },
  stored,
  onReplace,
}: {
  secret: SecretFieldProps;
  stored: StoredSecret;
  onReplace: () => void;
}) {
  const removing = draft.kind === 'remove';
  return (
    <StoredValue
      label={text.label}
      value={
        removing
          ? 'Wird beim Speichern entfernt.'
          : `Gespeichert am ${formatGermanDate(stored.setAt)} von ${stored.setByName}`
      }
      actions={
        removing ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => onDraftChange({ kind: 'keep' })}
            disabled={disabled}
          >
            Nicht entfernen
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={onReplace} disabled={disabled}>
              Ersetzen
            </Button>
            {removable && (
              <Button
                type="button"
                variant="outline"
                onClick={() => onDraftChange({ kind: 'remove' })}
                disabled={disabled}
              >
                Entfernen
              </Button>
            )}
          </>
        )
      }
    />
  );
}
