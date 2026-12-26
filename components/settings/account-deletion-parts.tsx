import type { ReactNode } from 'react';

import { SettingsCardHeading } from '@/components/settings/settings-card-heading';
import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';
import { Card, CardContent } from '@/components/ui/card';

// The layout and fixed words of „Konto löschen“, shared by the card and its skeleton.

/** The card; the phone app opens the page at its id. */
export function AccountDeletionFrame({ children }: { children: ReactNode }) {
  return (
    <Card id="konto-loeschen">
      <SettingsCardHeading {...SETTINGS_CARDS.accountDeletion} />
      <CardContent className="space-y-4 break-words">{children}</CardContent>
    </Card>
  );
}

function DeletionFact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-sm font-medium text-foreground">{term}</dt>
      <dd className="text-sm text-muted-foreground">{children}</dd>
    </div>
  );
}

/** Who decides about a member's account, what ends and what stays. */
export function AccountDeletionFacts({ organizationName }: { organizationName: string }) {
  return (
    <dl className="space-y-4">
      <DeletionFact term="Wer entscheidet">
        Der Admin von {organizationName}, denn dein Arbeitgeber ist für die Daten seiner Mitarbeiter
        verantwortlich.
      </DeletionFact>
      <DeletionFact term="Was endet">
        Dein Zugang zu {organizationName}. Danach siehst du dort nichts mehr. Dein Login mit E-Mail-Adresse
        und Profilbild kannst du löschen, sobald dein Zugang in allen Organisationen beendet ist.
      </DeletionFact>
      <DeletionFact term="Was bleibt">
        Arbeitszeiten, Arbeitsnachweise und Rechnungen mit deinem Namen und ihrem Änderungsverlauf. Dein
        Arbeitgeber muss sie gesetzlich aufbewahren.
      </DeletionFact>
    </dl>
  );
}

/** What an Admin reads before the way that fits their organization. */
export function AdminAccountDeletionNote({ organizationName }: { organizationName: string }) {
  return (
    <p className="text-sm text-muted-foreground">
      Du bist Admin von {organizationName}. Dein Konto lässt sich erst löschen, wenn es die Organisation nicht
      mehr gibt.
    </p>
  );
}

/** The way of an Admin whose organization can be deleted; the skeleton takes its lines from it. */
export const ADMIN_DELETES_ORGANIZATION_FIRST =
  'Lösche zuerst die Organisation. Danach kannst du dein Konto löschen, wenn du in keiner Organisation mehr Mitglied bist.';

export const ACCOUNT_DELETION_BUTTONS = {
  request: 'Löschung anfragen',
  withdraw: 'Anfrage zurückziehen',
  organization: 'Zur Organisation',
} as const;
