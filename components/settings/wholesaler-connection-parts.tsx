import { useId, type ReactElement, type ReactNode } from 'react';

import { Unseen } from '@/components/settings/settings-unseen';
import { FormPair } from '@/components/shared/form-layout';
import { StatusPill } from '@/components/ui/badge';
import { ListRow } from '@/components/ui/list-row';
import type { WholesalerAccessFlag } from '@/lib/wholesaler-access/connection-input';

// The layout and fixed words of Einstellungen → Großhändler, shared by the page and its loading screen.
// A module of its own, so the loading screen loads no server action.

/** A wholesaler's name with the state of its login. */
export function WholesalerHeading({
  name,
  connected,
  loading = false,
}: {
  name: string;
  connected: boolean;
  loading?: boolean;
}) {
  return (
    <>
      <Unseen loading={loading}>{name}</Unseen>
      <Unseen loading={loading}>
        <StatusPill domain="wholesalerAccess" state={connected ? 'set_up' : 'missing'}>
          {connected ? 'Zugang eingerichtet' : 'Nicht eingerichtet'}
        </StatusPill>
      </Unseen>
    </>
  );
}

/** What WerkFlow keeps of this wholesaler's secrets, and the safeguard where it keeps the password. */
export function secretsNote(passwordNeeded: boolean): string {
  return passwordNeeded
    ? 'Passwort und Client-Secret werden verschlüsselt gespeichert und nie wieder angezeigt.'
    : 'Das Passwort fragt der Shop selbst ab, WerkFlow speichert keins. Ein Client-Secret wird verschlüsselt gespeichert und nie wieder angezeigt.';
}

/** Label, required marker and helper text of the form's fields. */
export const WHOLESALER_CONNECTION_FIELDS = {
  supplier: {
    label: 'Lieferant',
    description: 'Bestellungen und Preise dieses Großhändlers landen bei diesem Lieferanten.',
  },
  userName: { label: 'Benutzername', required: true },
  customerNumber: {
    label: 'Kundennummer',
    description: 'Optional, wenn der Benutzername sie nicht schon enthält.',
  },
  password: {
    label: 'Passwort',
    description:
      'Das Passwort deines Zugangs im Shop des Großhändlers. Ändere das Shop-Passwort, wenn jemand mit Admin- oder Büro-Zugang das Unternehmen verlässt.',
  },
  clientSecret: {
    label: 'Client-Secret',
    description: 'Optional. Nur nötig, wenn dein Großhändler dir eins für die Preisabfrage gegeben hat.',
  },
} as const;

export const WHOLESALER_CONNECTION_SUBMIT = { label: 'Zugang speichern' } as const;

/** The supplier, then the login and the secrets side by side from `md` on. */
export function WholesalerConnectionFields({
  supplier,
  login,
  password,
  clientSecret,
}: {
  supplier: ReactElement;
  login: readonly [ReactElement, ReactElement];
  /** Null where the shop asks for the password itself. */
  password: ReactElement | null;
  clientSecret: ReactElement;
}) {
  return (
    <>
      {supplier}
      <FormPair>{login}</FormPair>
      <FormPair>{password ? [password, clientSecret] : [clientSecret, false]}</FormPair>
    </>
  );
}

/** What the form keeps without a field for it, and below it what the Admin can do with it. */
export function StoredValue({
  label,
  value,
  actions,
}: {
  label: string;
  value: string;
  actions?: ReactNode;
}) {
  const labelId = useId();
  return (
    <div className="grid min-w-0 content-start gap-1.5" role="group" aria-labelledby={labelId}>
      <p id={labelId} className="text-action font-medium">
        {label}
      </p>
      <p className="text-sm text-muted-foreground wrap-anywhere">{value}</p>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** An input with the way back to the stored secret beside it, on a phone below it. */
export function ReplacedSecret({ input, back }: { input: ReactElement; back: ReactElement }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">{input}</div>
      <div>{back}</div>
    </div>
  );
}

export const WHOLESALER_ACCESS_GROUP = {
  id: 'grosshaendler-zugaenge',
  title: 'Großhändler-Zugänge',
  description: 'Die Zugangsdaten richtet ein Admin ein.',
} as const;

/** Büro's rows: each wholesaler, and whether a login is stored. On a phone every state stands below its name. */
export function WholesalerAccessRows({
  rows,
  loading = false,
}: {
  rows: readonly WholesalerAccessFlag[];
  loading?: boolean;
}) {
  return (
    <ul className="divide-y">
      {rows.map(({ key, name, connected }) => (
        <li key={key}>
          <ListRow
            variant="result"
            skeleton={loading}
            className="flex flex-col items-start gap-1.5 md:flex-row md:items-center md:justify-between md:gap-4"
          >
            <span className="flex min-w-0 text-sm font-semibold wrap-anywhere">
              <Unseen loading={loading}>{name}</Unseen>
            </span>
            <Unseen loading={loading}>
              <StatusPill domain="wholesalerAccess" state={connected ? 'set_up' : 'missing'}>
                {`Zugang eingerichtet: ${connected ? 'ja' : 'nein'}`}
              </StatusPill>
            </Unseen>
          </ListRow>
        </li>
      ))}
    </ul>
  );
}
