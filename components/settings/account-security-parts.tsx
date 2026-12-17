import type { ReactNode } from 'react';
import { KeyRound, Mail } from 'lucide-react';

import { SettingsCardHeading } from '@/components/settings/settings-card-heading';
import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';
import { Card, CardContent } from '@/components/ui/card';
import { listRowClassName } from '@/components/ui/list-row';

// The layout of Einstellungen → Konto & Sicherheit, shared by the page and its skeleton.

/** The e-mail or the password card around its panel and, while a change runs, its steps. */
export function AccountSecurityCard({ card, children }: { card: 'email' | 'password'; children: ReactNode }) {
  return (
    <Card>
      <SettingsCardHeading {...SETTINGS_CARDS[card]} />
      <CardContent className="space-y-6 break-words">{children}</CardContent>
    </Card>
  );
}

const PANELS = {
  email: {
    label: 'Aktuelle E-Mail-Adresse',
    icon: Mail,
    hint: 'Diese Adresse ist aktuell mit deinem Konto verknüpft.',
  },
  password: {
    label: 'Sicherheit',
    icon: KeyRound,
    hint: 'Ändere dein Passwort und halte andere Sitzungen aktuell.',
  },
} as const;

/** What the account uses now, with the button that starts its change. */
export function AccountSecurityPanel({
  card,
  value,
  action,
}: {
  card: keyof typeof PANELS;
  value: string;
  action: ReactNode;
}) {
  const { label, icon: Icon, hint } = PANELS[card];
  return (
    // The row's classes without `ListRow`: its mark would take the card's height out of the loading-screen check.
    <div className={listRowClassName(false, 'flex-col items-stretch gap-3 bg-panel p-4')}>
      <p className="text-sm font-medium text-foreground">{label}</p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div className="shrink-0 rounded-full bg-muted p-2 text-muted-foreground">
            <Icon className="size-4" />
          </div>
          <div className="min-w-0">
            <p className="font-medium text-foreground">{value}</p>
            <p className="text-sm text-muted-foreground">{hint}</p>
          </div>
        </div>
        {action}
      </div>
    </div>
  );
}
