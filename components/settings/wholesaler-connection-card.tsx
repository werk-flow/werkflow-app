'use client';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { StatusPill } from '@/components/ui/badge';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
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
import { WholesalerSecretField } from './wholesaler-connection-secret';

const REMOVE_ERROR = 'Der Zugang konnte nicht entfernt werden. Versuche es erneut.';

/** What WerkFlow keeps of this wholesaler's secrets, and the safeguard where it keeps the password. */
function secretsNote(passwordNeeded: boolean): string {
  return passwordNeeded
    ? 'Passwort und Client-Secret werden verschlüsselt gespeichert und nie wieder angezeigt.'
    : 'Das Passwort fragt der Shop selbst ab, WerkFlow speichert keins. Ein Client-Secret wird verschlüsselt gespeichert und nie wieder angezeigt.';
}

/** An Admin's form for the organization's login at one wholesaler. Secrets go in, never come back. */
export function WholesalerConnectionCard({
  organizationId,
  wholesaler,
  suppliers,
  canStoreSecrets,
}: {
  organizationId: string;
  wholesaler: WholesalerConnectionView;
  suppliers: readonly SupplierOption[] | null;
  canStoreSecrets: boolean;
}) {
  const form = useWholesalerConnectionForm(organizationId, wholesaler, suppliers);
  const { connection } = wholesaler;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {wholesaler.name}
          <StatusPill domain="wholesalerAccess" state={connection ? 'set_up' : 'missing'}>
            {connection ? 'Zugang eingerichtet' : 'Nicht eingerichtet'}
          </StatusPill>
          <InlinePending active={form.isPending} label="Zugang wird gespeichert" />
        </CardTitle>
        <CardDescription>
          {canStoreSecrets ? secretsNote(wholesaler.passwordNeeded) : WHOLESALER_ACCESS_KEY_MISSING_MESSAGE}
        </CardDescription>
      </CardHeader>
      <form onSubmit={form.submit} noValidate>
        <CardContent className="grid gap-4 pb-6 sm:grid-cols-2">
          <SupplierField form={form} wholesaler={wholesaler} suppliers={suppliers} />
          <LoginFields form={form} wholesaler={wholesaler} />
          <ErrorText className="sm:col-span-2">{form.saveError}</ErrorText>
        </CardContent>
        <CardFooter className="flex flex-wrap gap-2 border-t">
          <Button type="submit" disabled={form.isPending}>
            {form.isPending ? 'Speichert…' : 'Zugang speichern'}
          </Button>
          {connection && (
            <RemoveConnectionButton
              organizationId={organizationId}
              wholesaler={wholesaler}
              connectionId={connection.id}
              revision={connection.revision}
            />
          )}
        </CardFooter>
      </form>
    </Card>
  );
}

/** A new connection picks its supplier; a stored one shows it, since its secrets are bound to it. */
function SupplierField({
  form,
  wholesaler,
  suppliers,
}: {
  form: ConnectionForm;
  wholesaler: WholesalerConnectionView;
  suppliers: readonly SupplierOption[] | null;
}) {
  if (wholesaler.connection) {
    return (
      <div className="grid gap-2 sm:col-span-2">
        <p className="text-sm font-medium">Lieferant</p>
        <p className="text-sm text-muted-foreground wrap-anywhere">{wholesaler.connection.supplierName}</p>
      </div>
    );
  }
  return (
    <Field
      label="Lieferant"
      htmlFor={form.ids.supplier}
      description={
        suppliers
          ? 'Bestellungen und Preise dieses Großhändlers landen bei diesem Lieferanten.'
          : 'Deine Organisation hat mehr als 1.000 Lieferanten, zu viele für diese Liste. WerkFlow nimmt den Lieferanten mit dem Namen des Großhändlers oder legt ihn an.'
      }
      className="sm:col-span-2"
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

function LoginFields({ form, wholesaler }: { form: ConnectionForm; wholesaler: WholesalerConnectionView }) {
  const { ids, errors, isPending } = form;
  return (
    <>
      <Field label="Benutzername" htmlFor={ids.userName} required error={errors[ids.userName]}>
        <Input
          id={ids.userName}
          autoComplete="off"
          value={form.userName}
          onChange={(event) => form.setUserName(event.target.value)}
          disabled={isPending}
        />
      </Field>
      <Field
        label="Kundennummer"
        htmlFor={ids.customerNumber}
        description="Optional, wenn der Benutzername sie nicht schon enthält."
      >
        <Input
          id={ids.customerNumber}
          autoComplete="off"
          value={form.customerNumber}
          onChange={(event) => form.setCustomerNumber(event.target.value)}
          disabled={isPending}
        />
      </Field>
      {wholesaler.passwordNeeded && (
        <WholesalerSecretField
          id={ids.password}
          label="Passwort"
          description="Das Passwort deines Zugangs im Shop des Großhändlers. Ändere das Shop-Passwort, wenn jemand mit Admin- oder Büro-Zugang das Unternehmen verlässt."
          stored={wholesaler.connection?.password ?? null}
          draft={form.password}
          onDraftChange={form.setPassword}
          removable={false}
          error={errors[ids.password]}
          disabled={isPending}
        />
      )}
      <WholesalerSecretField
        id={ids.clientSecret}
        label="Client-Secret"
        description="Optional. Nur nötig, wenn dein Großhändler dir eins für die Preisabfrage gegeben hat."
        stored={wholesaler.connection?.clientSecret ?? null}
        draft={form.clientSecret}
        onDraftChange={form.setClientSecret}
        removable
        error={errors[ids.clientSecret]}
        disabled={isPending}
      />
    </>
  );
}

function RemoveConnectionButton({
  organizationId,
  wholesaler,
  connectionId,
  revision,
}: {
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
      trigger={
        <Button type="button" variant="outline">
          Zugang entfernen
        </Button>
      }
      title={`Zugang zu ${wholesaler.name} entfernen?`}
      description="WerkFlow löscht Benutzername, Kundennummer, Passwort und Client-Secret. Der Lieferant bleibt. Danach öffnet WerkFlow weder Shop noch Preisabfrage dieses Großhändlers, bis du den Zugang neu eingibst."
      confirmLabel="Zugang entfernen"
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
