'use client';

import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { PasswordInput } from '@/components/ui/password-input';
import type { StoredSecret } from '@/lib/wholesaler-access/connection-input';
import { formatGermanDate } from '@/lib/utils';

/** What the form does with one write-only secret on save. */
export type SecretDraft = { kind: 'keep' } | { kind: 'set'; value: string } | { kind: 'remove' };

type SecretFieldProps = {
  id: string;
  label: string;
  description: string;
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
    return <SecretInput {...props} focusOnShowRef={focusOnShowRef} />;
  return (
    <StoredSecretRow
      {...props}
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
  id,
  label,
  description,
  stored,
  draft,
  onDraftChange,
  error,
  disabled,
  focusOnShowRef,
}: SecretFieldProps & { focusOnShowRef: React.RefObject<boolean> }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusOnShowRef.current) return;
    focusOnShowRef.current = false;
    input.current?.focus();
  }, [focusOnShowRef]);
  return (
    <Field label={label} htmlFor={id} description={description} error={error}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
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
        </div>
        {stored && (
          <Button
            type="button"
            variant="outline"
            onClick={() => onDraftChange({ kind: 'keep' })}
            disabled={disabled}
          >
            Nicht ersetzen
          </Button>
        )}
      </div>
    </Field>
  );
}

function StoredSecretRow({
  id,
  label,
  stored,
  draft,
  onDraftChange,
  removable,
  disabled,
  onReplace,
}: SecretFieldProps & { stored: StoredSecret; onReplace: () => void }) {
  const removing = draft.kind === 'remove';
  return (
    <div className="grid min-w-0 gap-2" role="group" aria-labelledby={`${id}-label`}>
      <p id={`${id}-label`} className="text-sm font-medium">
        {label}
      </p>
      <p className="text-sm text-muted-foreground wrap-anywhere">
        {removing
          ? 'Wird beim Speichern entfernt.'
          : `Gespeichert am ${formatGermanDate(stored.setAt)} von ${stored.setByName}`}
      </p>
      <div className="flex flex-wrap gap-2">
        {removing ? (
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
        )}
      </div>
    </div>
  );
}
