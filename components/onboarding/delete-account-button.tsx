'use client';

import { UnsentWorkHost } from '@/components/shared/unsent-work-host';
import { useState, useMemo } from 'react';
import { Trash2, AlertTriangle } from 'lucide-react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { describeFailure, SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { deleteAccount } from '@/lib/auth/actions';
import { clearServiceWorkerCaches } from '@/lib/offline/service-worker-caches';
import { loadDocument } from '@/lib/navigation/document-load';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { endSessionAfterCheck } from '@/components/shared/unsent-work-gate';
import { clearTodayOnDevice } from '@/lib/field-sync/device/today-wipe';
import { clearManualEntryBridge } from '@/lib/time-tracking/manual-entry-bridge-storage';
import { clearKiDrafts } from '@/lib/ai/chat-draft-clear';

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  has_memberships:
    'Dein Zugang ist noch nicht in jeder Organisation endgültig beendet. Der Admin muss ihn zuerst beenden, danach kannst du dein Konto löschen.',
  owns_organization:
    'Du bist Admin einer Organisation. Lösche zuerst die Organisation, danach kannst du dein Konto löschen.',
  delete_failed: 'Das Löschen des Kontos ist fehlgeschlagen. Bitte versuche es erneut.',
  subscription_end_failed:
    'Dein WerkFlow-Abo konnte gerade nicht beendet werden. Dein Konto ist nicht gelöscht. Versuche es erneut.',
};

export function DeleteAccountButton() {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [isOpen, setIsOpen] = useState(false);
  const { run: runDelete, isPending: isDeleting } = usePendingTask();
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async () => {
    setError(null);

    await runDelete(async () => {
      try {
        // Before the account goes: afterwards nothing on the device could be sent any more.
        await endSessionAfterCheck(setError, async () => {
          const result = await deleteAccount();

          if (!result.success) {
            setError(describeFailure(result.error, ERROR_MESSAGES, SHARED_FAILURE_MESSAGES.unexpected_error));
            return;
          }

          clearManualEntryBridge();
          clearKiDrafts();
          await clearServiceWorkerCaches();
          await clearTodayOnDevice();
          // Sign out locally and load the login page fresh — the deleted account's
          // other sessions are already gone server-side.
          await supabase.auth.signOut({ scope: 'local' });
          loadDocument('/login?message=account_deleted');
          return untilPageLeaves();
        });
      } catch {
        setError(SHARED_FAILURE_MESSAGES.unexpected_error);
      }
    });
  };

  return (
    <AlertDialog open={isOpen} onOpenChange={setIsOpen} pending={isDeleting}>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive">
          <Trash2 className="mr-2 size-4" />
          Konto löschen
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-full bg-destructive-soft">
              <AlertTriangle className="size-5 text-destructive" />
            </div>
            <AlertDialogTitle>Konto löschen?</AlertDialogTitle>
          </div>
          <AlertDialogDescription className="pt-2">
            Dein Login mit E-Mail-Adresse und Profilbild, deine Chats mit WerkFlow KI, deine Problemmeldungen
            und deine Einstellungen werden endgültig gelöscht. Das lässt sich nicht rückgängig machen. Warst
            du Mitglied einer Organisation, bleiben dein Name, deine Arbeitszeiten und deine anderen Einträge
            dort erhalten.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <AlertDialogFooter error={error}>
          <AlertDialogCancel disabled={isDeleting}>Abbrechen</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              // handleDelete shows its own failures in the dialog.
              void handleDelete();
            }}
            pending={isDeleting}
            variant="destructive"
          >
            {isDeleting ? 'Wird gelöscht…' : 'Konto löschen'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
      {/* The deletion ends the session, which may ask about unsent work: outside the app shell it renders here. */}
      <UnsentWorkHost />
    </AlertDialog>
  );
}
