'use client';

import { UnsentWorkHost } from '@/components/shared/unsent-work-host';
import { useState, useMemo } from 'react';
import { LogOut } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { clearEmailChangeChallengeQuietly } from '@/hooks/use-sign-out';
import { loadDocument } from '@/lib/navigation/document-load';
import { clearServiceWorkerCaches } from '@/lib/offline/service-worker-caches';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { endSessionAfterCheck } from '@/components/shared/unsent-work-gate';
import { clearTodayOnDevice } from '@/lib/field-sync/device/today-wipe';
import { clearManualEntryBridge } from '@/lib/time-tracking/manual-entry-bridge-storage';
import { clearKiDrafts } from '@/lib/ai/chat-draft-clear';

interface SignOutAndRedirectButtonProps {
  /** The validated invite code, or null when it is no longer known. */
  inviteCode: string | null;
}

/**
 * Signs out and opens the login page with the invite. The login page links
 * to the sign-up with the same invite, so the page never has to know whether
 * the invited address already has an account.
 */
export function SignOutAndRedirectButton({ inviteCode }: SignOutAndRedirectButtonProps) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { run: runSignOut, isPending: isLoading } = usePendingTask();
  const [error, setError] = useState<string | null>(null);

  const handleSignOutAndRedirect = async () => {
    setError(null);

    await runSignOut(async () => {
      try {
        await endSessionAfterCheck(setError, async () => {
          await clearEmailChangeChallengeQuietly();
          clearManualEntryBridge();
          clearKiDrafts();
          await clearServiceWorkerCaches();
          await clearTodayOnDevice();

          // Sign out the current user (explicit global preserves the pre-existing
          // default behavior of this flow).
          const { error: signOutError } = await supabase.auth.signOut({ scope: 'global' });
          if (signOutError) throw signOutError;

          // A full load so the next page starts without the old session in client state.
          loadDocument(
            inviteCode === null ? '/login' : `/login?invite_code=${encodeURIComponent(inviteCode)}`,
          );
          return untilPageLeaves();
        });
      } catch {
        setError('Die Abmeldung konnte nicht abgeschlossen werden. Bitte versuche es erneut.');
      }
    });
  };

  return (
    <div className="grid min-w-0 gap-2 max-md:w-full">
      <Button className="gap-1.5" onClick={handleSignOutAndRedirect} disabled={isLoading}>
        <LogOut aria-hidden />
        {isLoading ? 'Wird abgemeldet…' : 'Abmelden & anmelden'}
      </Button>
      <ErrorText>{error}</ErrorText>
      {/* The sign-out may ask about unsent work: outside the app shell it renders here. */}
      <UnsentWorkHost />
    </div>
  );
}
