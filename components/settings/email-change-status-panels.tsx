'use client';

import { CheckCircle2 } from 'lucide-react';

import { type CompletionState } from '@/components/settings/email-change-wizard-state';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { type EmailChangeWizardState } from '@/lib/settings/email-change.types';

export function EmailChangeCompletionPendingNotice({ wizardState }: { wizardState: EmailChangeWizardState }) {
  return (
    <div className="space-y-3" role="status">
      <p className="font-medium">Bestätigung der E-Mail-Änderung steht aus</p>
      <p className="text-sm text-muted-foreground">
        Die Änderung auf {wizardState.newEmail} wurde angefragt. Die Bestätigung fehlt noch. Bis der Vorgang
        geklärt ist, kannst du keine weitere E-Mail-Änderung starten. Bleibt der Status unverändert, wende
        dich bitte an den WerkFlow-Support.
      </p>
      <div className="flex items-center gap-2 text-sm">
        <span>Status prüfen</span>
        <RefreshButton label="Status der E-Mail-Änderung prüfen" />
      </div>
    </div>
  );
}

export function EmailChangeCompletedNotice({
  completionState,
  onDismiss,
}: {
  completionState: CompletionState;
  onDismiss: () => void;
}) {
  return (
    <div className="rounded-lg border bg-panel p-5">
      <div className="flex items-start gap-3">
        <div className="rounded-full bg-success-soft p-2 text-success-soft-foreground">
          <CheckCircle2 className="size-5" />
        </div>
        <div className="min-w-0 space-y-3">
          <div>
            <p className="font-medium text-foreground">E-Mail-Adresse erfolgreich aktualisiert</p>
            <p className="text-sm text-muted-foreground">
              Dein Konto verwendet jetzt die neue Adresse zum Login.
            </p>
          </div>
          <div className="rounded-lg border bg-background p-3 text-sm">
            <p className="text-muted-foreground">
              Bisherige Adresse:{' '}
              <span className="font-medium text-foreground">{completionState.previousEmail}</span>
            </p>
            <p className="mt-1 text-muted-foreground">
              Neue Adresse: <span className="font-medium text-foreground">{completionState.newEmail}</span>
            </p>
          </div>
          <Button type="button" variant="outline" onClick={onDismiss}>
            Fertig
          </Button>
        </div>
      </div>
    </div>
  );
}
