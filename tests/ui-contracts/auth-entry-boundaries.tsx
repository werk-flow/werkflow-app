// The reset and code pages in the sign-in layout's frame, as their routes draw them, beside the loading page
// of each route. The real browser client runs; the spec routes its requests.
import { useEffect, useReducer } from 'react';

import { ConfirmRecoveryLink } from '@/app/(auth)/reset-password/confirm-recovery-link';
import ResetPasswordLoading from '@/app/(auth)/reset-password/loading';
import { ResetPasswordForm } from '@/app/(auth)/reset-password/reset-password-form';
import VerifyLoading from '@/app/(auth)/verify/loading';
import { RESET_CONFIRM_LEAD, RESET_TITLE, resetLead } from '@/components/auth/entry-words';
import { OTPForm } from '@/components/otp-form';
import { StandaloneForm } from '@/components/shared/standalone-form';
import { StandaloneScreen } from '@/components/shared/standalone-screen';

export type AuthEntryContract = {
  view: 'confirm' | 'reset' | 'code';
  /** The route's loading page stands in for the page. */
  loading?: boolean;
  address?: string;
};

declare global {
  interface Window {
    uiContractAuthEntry: AuthEntryContract;
  }
}

const PHASE_EVENT = 'ui-contract:auth-entry-phase';

function Screen(): React.JSX.Element {
  const { view, loading, address } = window.uiContractAuthEntry;
  if (view === 'code') return loading ? <VerifyLoading /> : <OTPForm email={address ?? 'max@example.test'} />;
  if (loading) return <ResetPasswordLoading />;
  return view === 'confirm' ? (
    <StandaloneForm title={RESET_TITLE} description={RESET_CONFIRM_LEAD}>
      <ConfirmRecoveryLink />
    </StandaloneForm>
  ) : (
    <StandaloneForm title={RESET_TITLE} description={resetLead(address)}>
      <ResetPasswordForm expectsForm />
    </StandaloneForm>
  );
}

export function AuthEntryContractFixture(): React.JSX.Element {
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    window.addEventListener(PHASE_EVENT, redraw);
    return () => window.removeEventListener(PHASE_EVENT, redraw);
  }, []);
  return (
    <StandaloneScreen>
      <div className="w-full max-w-md">
        <Screen />
      </div>
    </StandaloneScreen>
  );
}
