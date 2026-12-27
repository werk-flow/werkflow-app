import type { ReactNode } from 'react';

import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';

// The phone app links directly to this group.
export const DELETION_GROUP = { id: 'konto-loeschen', ...SETTINGS_CARDS.accountDeletion } as const;

function DeletionFact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm font-medium text-foreground">{term}</dt>
      <dd className="text-sm wrap-anywhere text-muted-foreground">{children}</dd>
    </div>
  );
}

/** Who decides about a member's account, what ends and what stays. */
export function AccountDeletionFacts({ organizationName }: { organizationName: string }) {
  return (
    <dl className="wrap-anywhere">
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
    <p className="text-sm wrap-anywhere text-muted-foreground">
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
