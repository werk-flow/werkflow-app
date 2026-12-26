// The pages a signed-in person leaves for the app (`/`, `/login`, `/verify`) with the real target rule and
// the real session check; only the Supabase client's answer, the memberships and the leaf components are
// replaced. `next` comes from the client: the server checks it here, at the moment of use.
import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { AuthApiError, AuthRetryableFetchError, type AuthError } from '@supabase/supabase-js';
import { Component, isValidElement, type JSXElementConstructor, type ReactNode } from 'react';

type Search = { next?: string | string[]; invite_code?: string; message?: string };

const INVITE_CODE = '40000000-0000-4000-8000-000000000004';
let signedIn = true;
let authFails = false;
let sessionError: AuthError | null = null;
let memberships: unknown[] = [];
let prestartMemberships: unknown[] = [];

mock.module('server-only', () => ({}));
const navigation = { ...(await import('next/navigation')) };
mock.module('next/navigation', () => ({
  ...navigation,
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
mock.module('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (name === 'verify_address' ? { value: 'max@example.test' } : undefined),
  }),
}));
mock.module('@/lib/env/public', () => ({
  getSupabaseUrl: () => 'http://auth.internal',
  getSupabasePublishableKey: () => 'publishable',
}));
mock.module('@supabase/ssr', () => ({
  createServerClient: () => ({
    auth: {
      getSession: async () => ({
        data: { session: signedIn && !sessionError ? { access_token: 'token' } : null },
        error: sessionError,
      }),
    },
  }),
}));
mock.module('@/lib/supabase/admin', () => ({
  createSupabaseAdminClient: () => ({
    rpc: async () => ({
      data: [{ status: 'pending', expires_at: null, org_name: 'Muster SHK' }],
      error: null,
    }),
  }),
}));
mock.module('@/lib/data/cached', () => ({
  getCachedUser: async () => {
    if (authFails) throw new Error('auth unavailable');
    return { data: { user: signedIn ? { id: 'caller' } : null } };
  },
  getCachedMemberships: async () => memberships,
  getCachedPrestartMemberships: async () => prestartMemberships,
}));
const LoginForm = () => null;
const AcceptInviteButton = () => null;
const OTPForm = () => null;
const SignupForm = () => null;
const ResetPasswordForm = () => null;
mock.module('@/app/(auth)/login/login-form', () => ({ LoginForm }));
mock.module('@/app/(auth)/login/accept-invite-button', () => ({ AcceptInviteButton }));
mock.module('@/app/(auth)/signup/signup-form', () => ({ SignupForm }));
mock.module('@/app/(auth)/reset-password/reset-password-form', () => ({ ResetPasswordForm }));
mock.module('@/app/(auth)/reset-password/confirm-recovery-link', () => ({ ConfirmRecoveryLink: () => null }));
mock.module('@/components/otp-form', () => ({ OTPForm }));

const { default: Home } = await import('@/app/page');
const { default: LoginPage } = await import('@/app/(auth)/login/page');
const { default: VerifyPage } = await import('@/app/(auth)/verify/page');
const { default: SignupPage } = await import('@/app/(auth)/signup/page');
const { default: ResetPasswordPage } = await import('@/app/(auth)/reset-password/page');
const { AuthUnavailableError } = await import('@/lib/auth/identity-errors');

/** A function component, not a class: a class component's prototype is a React `Component`. */
function isFunctionComponent<Props>(
  type: string | JSXElementConstructor<Props>,
): type is (props: Props) => ReactNode | Promise<ReactNode> {
  return typeof type === 'function' && !(type.prototype instanceof Component);
}

/** The props of the first element of `type` in a rendered tree; function components on the way are called. */
async function propsOf(node: ReactNode, type: unknown): Promise<Record<string, unknown> | null> {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = await propsOf(child, type);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement<Record<string, unknown> & { children?: ReactNode }>(node)) return null;
  if (node.type === type) return node.props;
  const inChildren = await propsOf(node.props.children, type);
  if (inChildren || !isFunctionComponent(node.type)) return inChildren;
  return propsOf(await node.type(node.props), type);
}

/** Where the page sends the person, or null when it renders. */
async function target(render: () => ReactNode | Promise<ReactNode>): Promise<string | null> {
  try {
    await propsOf(await render(), 'nothing');
    return null;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('redirect:')) return error.message.slice(9);
    throw error;
  }
}

const pages = {
  '/': (search: Search) => Home({ searchParams: Promise.resolve(search) }),
  '/login': (search: Search) => LoginPage({ searchParams: Promise.resolve(search) }),
  '/verify': (search: Search) => VerifyPage({ searchParams: Promise.resolve(search) }),
};
const member = () => {
  memberships = [{ orgId: 'organization' }];
  prestartMemberships = [];
};

for (const [name, page] of Object.entries(pages)) {
  member();
  // The opened page, query included; without one the start page, as before.
  for (const path of ['/einstellungen/konto-sicherheit', '/auftraege?tab=offen&q=a%26b', '/dashboard']) {
    assert.equal(await target(() => page({ next: path })), path, `${name} ${path}`);
  }
  assert.equal(await target(() => page({})), '/dashboard', name);

  // Foreign origins, auth pages (no loop), handlers and pages outside the signed-in areas are no target.
  for (const hostile of [
    '//evil.example',
    '/\\evil.example',
    '@evil.example',
    '.evil.example',
    'https://evil.example/kunden',
    'javascript:alert(1)',
    '%2F%2Fevil.example',
    '/%2F/evil.example',
    '/%5Cevil.example',
    '/.//evil.example',
    '/kunden/..//evil.example',
    '/\t/evil.example',
    '/',
    '/login',
    '/login/',
    '/login?next=/kunden',
    '/signup',
    '/verify',
    '/forgot-password',
    '/reset-password',
    '/auth/callback?code=x',
    '/invite-error',
    '/api/health',
    '/kunden/../login',
    '/kunden/%2e%2e/login',
    '/kundenfremd',
    '',
  ]) {
    assert.equal(await target(() => page({ next: hostile })), '/dashboard', `${name} ${hostile}`);
  }
  assert.equal(await target(() => page({ next: ['/kunden', '/auftraege'] })), '/dashboard', name);

  // The gate wins: without a current membership the opened page waits.
  memberships = [];
  assert.equal(await target(() => page({ next: '/kunden' })), '/onboarding/start', name);
  prestartMemberships = [{ orgId: 'organization' }];
  assert.equal(await target(() => page({ next: '/kunden' })), '/onboarding/meine-aufgaben', name);

  // An identity check that cannot complete stays a failure: no redirect, no sign-in form.
  authFails = true;
  await assert.rejects(
    target(() => page({ next: '/kunden' })),
    /auth unavailable/,
    name,
  );
  authFails = false;
}

// A signed-in person with an invite accepts it first, whatever `next` says.
member();
const invited: Search = { invite_code: INVITE_CODE, next: '/kunden' };
assert.equal(await target(() => pages['/login'](invited)), null);
assert.deepEqual(await propsOf(await pages['/login'](invited), AcceptInviteButton), {
  inviteCode: INVITE_CODE,
});

// The forms get only a checked path, and the invite and the messages as before.
signedIn = false;
const loginProps = async (search: Search) => propsOf(await pages['/login'](search), LoginForm);
assert.equal((await loginProps({ next: '/kunden?q=1' }))?.returnPath, '/kunden?q=1');
assert.equal((await loginProps({ next: '//evil.example' }))?.returnPath, null);
assert.equal((await loginProps(invited))?.inviteCode, INVITE_CODE);
assert.equal(
  (await loginProps({ message: 'account_deleted' }))?.successMessage,
  'Dein Konto wurde erfolgreich gelöscht.',
);
assert.match(
  String((await loginProps({ message: 'password_reset_success' }))?.successMessage),
  /erfolgreich zurückgesetzt/,
);
const codeProps = async (search: Search) => propsOf(await pages['/verify'](search), OTPForm);
assert.equal((await codeProps({ next: '/kunden?q=1' }))?.returnPath, '/kunden?q=1');
assert.equal((await codeProps({ next: '/login' }))?.returnPath, null);

// Each page that reads the session itself. A refresh that could not complete is a failure (app/error.tsx),
// never the form of a signed-out person; no session, or one Auth rejected, still shows it.
const noSearch = Promise.resolve({});
for (const [name, render, form] of [
  ['/', () => pages['/']({}), null],
  ['/login', () => pages['/login']({}), LoginForm],
  ['/verify', () => pages['/verify']({}), OTPForm],
  ['/signup', () => SignupPage({ searchParams: noSearch }), SignupForm],
  ['/reset-password', () => ResetPasswordPage({ searchParams: noSearch }), ResetPasswordForm],
] as const) {
  sessionError = new AuthRetryableFetchError('private gateway detail', 503);
  await assert.rejects(target(render), AuthUnavailableError, name);

  for (const rejected of [null, new AuthApiError('revoked refresh', 400, 'refresh_token_not_found')]) {
    sessionError = rejected;
    if (form) assert.ok(await propsOf(await render(), form), `${name} shows its form`);
    else assert.equal(await target(render), '/login');
  }
}
