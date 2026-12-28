import { KeyRound, Mail } from 'lucide-react';
import type { ReactNode } from 'react';
import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';
import { FormSummary } from '@/components/shared/form-steps';

export const EMAIL_GROUP = { id: 'email', ...SETTINGS_CARDS.email } as const;
export const PASSWORD_GROUP = { id: 'passwort', ...SETTINGS_CARDS.password } as const;
export const EMAIL_START = 'E-Mail-Adresse ändern';
export const PASSWORD_START = 'Passwort ändern';

export function EmailSummary({ email, action }: { email: string | undefined; action: ReactNode }) {
  return (
    <FormSummary
      icon={Mail}
      label="Aktuelle E-Mail-Adresse"
      value={email || '—'}
      hint="Diese Adresse ist aktuell mit deinem Konto verknüpft."
      action={action}
    />
  );
}

export function PasswordSummary({ action }: { action: ReactNode }) {
  return (
    <FormSummary
      icon={KeyRound}
      label="Sicherheit"
      value="Passwort aktualisieren"
      hint="Ändere dein Passwort und halte andere Sitzungen aktuell."
      action={action}
    />
  );
}
