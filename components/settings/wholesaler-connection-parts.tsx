import type { ReactNode } from 'react';

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';

// The layout and fixed words of the Admin's card for one wholesaler, shared by
// the card (wholesaler-connection-card.tsx) and the loading screen. A module
// of its own, so the loading screen loads no server action.

/** What the pill beside the name says. */
export const WHOLESALER_CONNECTION_STATE = {
  setUp: 'Zugang eingerichtet',
  missing: 'Nicht eingerichtet',
} as const;

/** What WerkFlow keeps of this wholesaler's secrets, and the safeguard where it keeps the password. */
export function secretsNote(passwordNeeded: boolean): string {
  return passwordNeeded
    ? 'Passwort und Client-Secret werden verschlüsselt gespeichert und nie wieder angezeigt.'
    : 'Das Passwort fragt der Shop selbst ab, WerkFlow speichert keins. Ein Client-Secret wird verschlüsselt gespeichert und nie wieder angezeigt.';
}

/** Label, required marker and helper text of the card's fields. */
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

/** The card: the wholesaler's name with its pill, the note on its secrets, then the body. */
export function WholesalerConnectionFrame({
  title,
  description,
  children,
}: {
  /** The name, the pill and the card's pending state. */
  title: ReactNode;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      {children}
    </Card>
  );
}

/** The fields in two columns from `sm` on, and the footer with the save. */
export function WholesalerConnectionBody({ fields, footer }: { fields: ReactNode; footer: ReactNode }) {
  return (
    <>
      <CardContent className="grid gap-4 pb-6 sm:grid-cols-2">{fields}</CardContent>
      <CardFooter className="flex flex-wrap gap-2 border-t">{footer}</CardFooter>
    </>
  );
}
