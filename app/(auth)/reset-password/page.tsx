import type { Metadata } from 'next';

import { RESET_CONFIRM_LEAD, RESET_TITLE, resetLead } from '@/components/auth/entry-words';
import { StandaloneForm } from '@/components/shared/standalone-form';
import { getCachedUser } from '@/lib/data/cached';
import { getSupabaseServerSession } from '@/lib/supabase/server';

import { ConfirmRecoveryLink } from './confirm-recovery-link';
import { ResetPasswordForm } from './reset-password-form';

export const metadata: Metadata = {
  title: 'Passwort zurücksetzen',
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string }>;
}) {
  // The link from the reset email arrives here through /auth/callback, which
  // signs in nobody: the person confirms first (lib/auth/recovery-link.ts).
  const { step } = await searchParams;
  if (step === 'confirm') {
    return (
      <StandaloneForm title={RESET_TITLE} description={RESET_CONFIRM_LEAD}>
        <ConfirmRecoveryLink />
      </StandaloneForm>
    );
  }

  // The confirmed link signed its account in; the person sees which one.
  const { session } = await getSupabaseServerSession();
  const email = session ? (await getCachedUser()).data.user?.email : undefined;
  return (
    <StandaloneForm title={RESET_TITLE} description={resetLead(email)}>
      <ResetPasswordForm expectsForm={email !== undefined} />
    </StandaloneForm>
  );
}
