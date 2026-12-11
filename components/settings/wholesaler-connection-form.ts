'use client';

import { useState } from 'react';
import { useBanner } from '@/components/ui/banner';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { saveWholesalerConnection } from '@/lib/wholesaler-access/connection-actions';
import type { SupplierOption, WholesalerConnectionView } from '@/lib/wholesaler-access/connection-input';
import { WHOLESALER_CONNECTION_MESSAGES } from '@/lib/wholesaler-access/connection-messages';
import type { SecretDraft } from './wholesaler-connection-secret';

export const NEW_SUPPLIER = 'new';
const SAVE_ERROR = 'Der Zugang konnte nicht gespeichert werden. Versuche es erneut.';

type FieldErrors = Partial<Record<string, string>>;
type FieldIds = Record<'supplier' | 'userName' | 'customerNumber' | 'password' | 'clientSecret', string>;

/** The supplier a new connection starts with: the one named like the wholesaler, or a new one. */
function initialSupplier(name: string, suppliers: readonly SupplierOption[] | null): string {
  if (!suppliers) return NEW_SUPPLIER;
  const lower = name.toLocaleLowerCase('de-DE');
  return suppliers.find((supplier) => supplier.name.toLocaleLowerCase('de-DE') === lower)?.id ?? NEW_SUPPLIER;
}

/**
 * Focuses the first control of the form whose id has an error, in rendered order; true when the
 * form must not submit. The form walk stands in for `focusFirstInvalidField`, whose import split
 * a shared chunk and added a script to the Aufgaben and settings journeys (audit:lab:office, as
 * the count view found: werk-flow/werkflow-planning#15, decision 29).
 */
function focusFirstInvalidControl(form: HTMLFormElement, errors: FieldErrors): boolean {
  if (!Object.values(errors).some(Boolean)) return false;
  for (const control of form.elements) {
    if (control instanceof HTMLElement && errors[control.id]) {
      control.focus();
      break;
    }
  }
  return true;
}

/** The fields a submit refuses before it reaches the server, by control id. */
function validate(
  ids: FieldIds,
  password: { needed: boolean; stored: boolean },
  values: { userName: string; password: SecretDraft; clientSecret: SecretDraft },
): FieldErrors {
  const errors: FieldErrors = {};
  if (values.userName.trim() === '') errors[ids.userName] = 'Gib den Benutzernamen ein.';
  const { clientSecret } = values;
  const draft = values.password;
  const asksPassword = password.needed && (!password.stored || draft.kind === 'set');
  if (asksPassword && (draft.kind !== 'set' || draft.value === ''))
    errors[ids.password] = password.stored ? 'Gib das neue Passwort ein.' : 'Gib das Passwort ein.';
  if (clientSecret.kind === 'set' && clientSecret.value === '')
    errors[ids.clientSecret] = 'Gib das neue Client-Secret ein.';
  return errors;
}

export type ConnectionForm = ReturnType<typeof useWholesalerConnectionForm>;

/** The state and submit of one wholesaler's login form. */
export function useWholesalerConnectionForm(
  organizationId: string,
  wholesaler: WholesalerConnectionView,
  suppliers: readonly SupplierOption[] | null,
) {
  const { connection } = wholesaler;
  const ids: FieldIds = {
    supplier: `${wholesaler.key}-supplier`,
    userName: `${wholesaler.key}-user-name`,
    customerNumber: `${wholesaler.key}-customer-number`,
    password: `${wholesaler.key}-password`,
    clientSecret: `${wholesaler.key}-client-secret`,
  };
  const [supplier, setSupplier] = useState(() => initialSupplier(wholesaler.name, suppliers));
  const [userName, setUserName] = useState(connection?.userName ?? '');
  const [customerNumber, setCustomerNumber] = useState(connection?.customerNumber ?? '');
  const [password, setPassword] = useState<SecretDraft>({ kind: 'keep' });
  const [clientSecret, setClientSecret] = useState<SecretDraft>({ kind: 'keep' });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState<string>();
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(saveWholesalerConnection);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const nextErrors = validate(
      ids,
      { needed: wholesaler.passwordNeeded, stored: Boolean(connection?.password) },
      { userName, password, clientSecret },
    );
    setErrors(nextErrors);
    if (focusFirstInvalidControl(form, nextErrors)) return;
    setSaveError(undefined);
    try {
      const result = await run({
        organizationId,
        wholesalerKey: wholesaler.key,
        supplier: supplier === NEW_SUPPLIER ? { kind: 'new' } : { kind: 'existing', supplierId: supplier },
        expectedConnectionId: connection?.id ?? null,
        expectedRevision: connection?.revision ?? null,
        userName,
        customerNumber,
        password: wholesaler.passwordNeeded && password.kind === 'set' ? password.value : null,
        clientSecret,
      });
      if (!result.success) {
        setSaveError(describeFailure(result.error, WHOLESALER_CONNECTION_MESSAGES, SAVE_ERROR));
        return;
      }
      setPassword({ kind: 'keep' });
      setClientSecret({ kind: 'keep' });
      showBanner({ message: `Der Zugang zu ${wholesaler.name} wurde gespeichert.`, variant: 'success' });
    } catch {
      setSaveError(SAVE_ERROR);
    }
  };

  return {
    ids,
    supplier,
    setSupplier,
    userName,
    setUserName,
    customerNumber,
    setCustomerNumber,
    password,
    setPassword,
    clientSecret,
    setClientSecret,
    errors,
    saveError,
    isPending,
    submit,
  };
}
