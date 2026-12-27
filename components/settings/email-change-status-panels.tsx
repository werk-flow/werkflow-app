'use client';

import { FormStepActions } from '@/components/shared/form-steps';

import { type CompletionState } from '@/components/settings/email-change-wizard-state';
import { Button } from '@/components/ui/button';
import { RefreshCw } from 'lucide-react';
import { useHydrated } from '@/hooks/use-hydrated';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { type EmailChangeWizardState } from '@/lib/settings/email-change.types';

export function EmailChangeCompletionPendingNotice({ wizardState }: { wizardState: EmailChangeWizardState }) {
  const hydrated = useHydrated();
  const { refresh, isPending } = useRouterRefresh();
  return (
    <>
      <div className="wrap-anywhere" role="status">
        <p className="font-medium">Bestätigung der E-Mail-Änderung steht aus</p>
        <p className="text-sm text-muted-foreground">
          Die Änderung auf {wizardState.newEmail} wurde angefragt. Die Bestätigung fehlt noch. Bis der Vorgang
          geklärt ist, kannst du keine weitere E-Mail-Änderung starten. Bleibt der Status unverändert, wende
          dich bitte an den WerkFlow-Support.
        </p>
      </div>
      <FormStepActions>
        <Button
          type="button"
          variant="outline"
          aria-label="Status der E-Mail-Änderung prüfen"
          disabled={!hydrated}
          pending={isPending}
          onClick={refresh}
        >
          <RefreshCw aria-hidden="true" />
          Status prüfen
        </Button>
      </FormStepActions>
    </>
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
    <>
      <div role="status" className="wrap-anywhere">
        <p className="font-medium">E-Mail-Adresse erfolgreich aktualisiert</p>
        <p className="text-sm text-muted-foreground">
          Dein Konto verwendet jetzt die neue Adresse zum Login.
        </p>
        <p className="text-sm">Bisherige Adresse: {completionState.previousEmail}</p>
        <p className="text-sm">Neue Adresse: {completionState.newEmail}</p>
      </div>
      <FormStepActions>
        <Button type="button" variant="ghost" onClick={onDismiss}>
          Fertig
        </Button>
      </FormStepActions>
    </>
  );
}
