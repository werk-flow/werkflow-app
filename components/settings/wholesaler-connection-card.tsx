'use client';

import { useState } from 'react';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import type { FormGroupProps } from '@/components/shared/form-body';
import { FormGroup } from '@/components/shared/form-layout';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { removeWholesalerConnection } from '@/lib/wholesaler-access/connection-actions';
import type { SupplierOption, WholesalerConnectionView } from '@/lib/wholesaler-access/connection-input';
import {
  WHOLESALER_ACCESS_KEY_MISSING_MESSAGE,
  WHOLESALER_CONNECTION_MESSAGES,
} from '@/lib/wholesaler-access/connection-messages';
import { NEW_SUPPLIER, useWholesalerConnectionForm, type ConnectionForm } from './wholesaler-connection-form';
import {
  secretsNote,
  StoredValue,
  WHOLESALER_CONNECTION_FIELDS,
  WHOLESALER_CONNECTION_SUBMIT,
  WholesalerConnectionFields,
  WholesalerHeading,
} from './wholesaler-connection-parts';
import { WholesalerSecretField } from './wholesaler-connection-secret';

const REMOVE = 'Zugang entfernen';
const REMOVE_ERROR = 'Der Zugang konnte nicht entfernt werden. Versuche es erneut.';

/** An Admin's form for the organization's login at one wholesaler. Secrets go in, never come back. */
export function WholesalerConnectionCard({
  organizationId,
  wholesaler,
  suppliers,
  canStoreSecrets,
  first,
  primary,
  stale,
}: {
  organizationId: string;
  wholesaler: WholesalerConnectionView;
  suppliers: readonly SupplierOption[] | null;
  canStoreSecrets: boolean;
  first: boolean;
  primary: boolean;
  /** The failed refresh of the one read behind every wholesaler. */
  stale: NonNullable<FormGroupProps['stale']>;
}) {
  const form = useWholesalerConnectionForm(organizationId, wholesaler, suppliers);
  const [removing, setRemoving] = useState(false);
  const { connection } = wholesaler;
  return (
    <>
      <FormGroup
        id={`zugang-${wholesaler.key}`}
        title={wholesaler.name}
        heading={<WholesalerHeading name={wholesaler.name} connected={connection !== null} />}
        description={
          canStoreSecrets ? secretsNote(wholesaler.passwordNeeded) : WHOLESALER_ACCESS_KEY_MISSING_MESSAGE
        }
        first={first}
        covered={stale.stale && !first}
        primary={primary}
        stale={stale}
        state={{
          kind: 'ready',
          sections: [
            { fields: <ConnectionFields form={form} wholesaler={wholesaler} suppliers={suppliers} /> },
          ],
          onSubmit: (event) => void form.submit(event),
          submit: { ...WHOLESALER_CONNECTION_SUBMIT, pending: form.isPending, pendingLabel: 'Speichert…' },
          error: form.saveError ?? null,
          ...(connection && { secondary: { label: REMOVE, onClick: () => setRemoving(true) } }),
        }}
      />
      {connection && (
        <RemoveConnectionDialog
          open={removing}
          onOpenChange={setRemoving}
          organizationId={organizationId}
          wholesaler={wholesaler}
          connectionId={connection.id}
          revision={connection.revision}
        />
      )}
    </>
  );
}

type ConnectionFieldsProps = {
  form: ConnectionForm;
  wholesaler: WholesalerConnectionView;
  suppliers: readonly SupplierOption[] | null;
};

/** A new connection picks its supplier; a stored one shows it, since its secrets are bound to it. */
function SupplierField({ form, wholesaler, suppliers }: ConnectionFieldsProps) {
  if (wholesaler.connection)
    return (
      <StoredValue
        label={WHOLESALER_CONNECTION_FIELDS.supplier.label}
        value={wholesaler.connection.supplierName}
      />
    );
  return (
    <Field
      density="form"
      label={WHOLESALER_CONNECTION_FIELDS.supplier.label}
      htmlFor={form.ids.supplier}
      description={
        suppliers
          ? WHOLESALER_CONNECTION_FIELDS.supplier.description
          : 'Deine Organisation hat mehr als 1.000 Lieferanten, zu viele für diese Liste. WerkFlow nimmt den Lieferanten mit dem Namen des Großhändlers oder legt ihn an.'
      }
    >
      <SearchableSelect
        id={form.ids.supplier}
        value={form.supplier}
        onChange={form.setSupplier}
        options={[
          { value: NEW_SUPPLIER, label: `Neu anlegen: ${wholesaler.name}` },
          ...(suppliers ?? []).map((option) => ({ value: option.id, label: option.name })),
        ]}
        searchPlaceholder="Lieferant suchen"
        emptyMessage="Kein Lieferant gefunden"
        disabled={form.isPending}
      />
    </Field>
  );
}

function ConnectionFields({ form, wholesaler, suppliers }: ConnectionFieldsProps) {
  const { ids, errors, isPending } = form;
  const { connection } = wholesaler;
  const userName = (
    <Field
      density="form"
      label={WHOLESALER_CONNECTION_FIELDS.userName.label}
      required={WHOLESALER_CONNECTION_FIELDS.userName.required}
      htmlFor={ids.userName}
      error={errors[ids.userName]}
    >
      <Input
        id={ids.userName}
        autoComplete="off"
        value={form.userName}
        onChange={(event) => form.setUserName(event.target.value)}
        disabled={isPending}
      />
    </Field>
  );
  const customerNumber = (
    <Field
      density="form"
      label={WHOLESALER_CONNECTION_FIELDS.customerNumber.label}
      description={WHOLESALER_CONNECTION_FIELDS.customerNumber.description}
      htmlFor={ids.customerNumber}
    >
      <Input
        id={ids.customerNumber}
        autoComplete="off"
        value={form.customerNumber}
        onChange={(event) => form.setCustomerNumber(event.target.value)}
        disabled={isPending}
      />
    </Field>
  );
  const password = wholesaler.passwordNeeded ? (
    <WholesalerSecretField
      text={WHOLESALER_CONNECTION_FIELDS.password}
      id={ids.password}
      stored={connection?.password ?? null}
      draft={form.password}
      onDraftChange={form.setPassword}
      removable={false}
      error={errors[ids.password]}
      disabled={isPending}
    />
  ) : null;
  const clientSecret = (
    <WholesalerSecretField
      text={WHOLESALER_CONNECTION_FIELDS.clientSecret}
      id={ids.clientSecret}
      stored={connection?.clientSecret ?? null}
      draft={form.clientSecret}
      onDraftChange={form.setClientSecret}
      removable
      error={errors[ids.clientSecret]}
      disabled={isPending}
    />
  );
  return (
    <WholesalerConnectionFields
      supplier={<SupplierField form={form} wholesaler={wholesaler} suppliers={suppliers} />}
      login={[userName, customerNumber]}
      password={password}
      clientSecret={clientSecret}
    />
  );
}

function RemoveConnectionDialog({
  open,
  onOpenChange,
  organizationId,
  wholesaler,
  connectionId,
  revision,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  wholesaler: WholesalerConnectionView;
  connectionId: string;
  /** The revision the page showed: a newer save of the login is never removed. */
  revision: string;
}) {
  const { showBanner } = useBanner();
  const remove = useServerAction(removeWholesalerConnection);
  return (
    <ConfirmActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Zugang zu ${wholesaler.name} entfernen?`}
      description="WerkFlow löscht Benutzername, Kundennummer, Passwort und Client-Secret. Der Lieferant bleibt. Danach öffnet WerkFlow weder Shop noch Preisabfrage dieses Großhändlers, bis du den Zugang neu eingibst."
      confirmLabel={REMOVE}
      variant="destructive"
      onConfirm={async () => {
        const result = await remove.run({
          organizationId,
          wholesalerKey: wholesaler.key,
          connectionId,
          revision,
        });
        if (!result.success)
          return describeFailure(result.error, WHOLESALER_CONNECTION_MESSAGES, REMOVE_ERROR);
        showBanner({ message: `Der Zugang zu ${wholesaler.name} wurde entfernt.`, variant: 'success' });
        return null;
      }}
    />
  );
}
