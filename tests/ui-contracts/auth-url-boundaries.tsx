import { useEffect, useState } from 'react';

import { ResetPasswordForm } from '@/app/(auth)/reset-password/reset-password-form';
import { OTPForm } from '@/components/otp-form';
import { EmailChangeCard } from '@/components/settings/email-change-card';
import { BannerProvider } from '@/components/ui/banner';
import { UserProfileProvider } from '@/components/user/user-profile-context';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { emailChangeState } from './email-change-service-boundaries';

const CURRENT_CODE = emailChangeState('verify_current');
const NEW_CODE = emailChangeState('verify_new');

/** Shows which account the real browser client holds once it has read the page URL. */
function StoredSessionProbe(): React.JSX.Element {
  const [account, setAccount] = useState('Wird gelesen');
  useEffect(() => {
    createSupabaseBrowserClient()
      .auth.getSession()
      .then(({ data }) => setAccount(data.session?.user.id ?? 'keines'))
      .catch(() => setAccount('Fehler'));
  }, []);
  return <output aria-label="Angemeldetes Konto">{account}</output>;
}

/** The button stands for a refresh of the page: the server says that no change is open any more. */
function EmailChangeFixture({ state }: { state: typeof CURRENT_CODE }): React.JSX.Element {
  const [serverState, setServerState] = useState(state);
  return (
    <BannerProvider>
      <UserProfileProvider
        initialProfile={{
          id: 'contract-user',
          firstName: 'Max',
          lastName: 'Muster',
          email: 'alt@example.test',
          avatarPath: null,
          avatarUrl: null,
        }}
      >
        <EmailChangeCard initialState={serverState} />
        <button type="button" onClick={() => setServerState(emailChangeState('idle'))}>
          Seite neu lesen
        </button>
      </UserProfileProvider>
    </BannerProvider>
  );
}

const FIXTURES = {
  'auth-url-session': <StoredSessionProbe />,
  'auth-url-reset-form': <ResetPasswordForm />,
  'auth-url-code-form': <OTPForm email="max@example.test" />,
  'auth-url-email-current': <EmailChangeFixture state={CURRENT_CODE} />,
  'auth-url-email-new': <EmailChangeFixture state={NEW_CODE} />,
};
export type AuthUrlFixtureName = keyof typeof FIXTURES;

export function isAuthUrlFixture(name: string): name is AuthUrlFixtureName {
  return name in FIXTURES;
}

export function AuthUrlContractFixture({ name }: { name: AuthUrlFixtureName }): React.JSX.Element {
  return (
    <main>
      <h1>Komponentenverträge</h1>
      {FIXTURES[name]}
    </main>
  );
}
