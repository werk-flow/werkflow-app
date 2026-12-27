import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createFieldSyncClient } from '../api/field-sync-client';
import { ANNA, memoryVault, scriptedAuth, settled, meOf, THIS_APP, tokensOf } from '../session/fixtures';
import { createSession, type SignInFailure } from '../session/session';
import { createSessionStore } from '../session/session-store';
import { useSignInForm } from './sign-in-form';

type Form = ReturnType<typeof useSignInForm>;

/**
 * A form drawn once and never again, so whatever it sends comes from the fields' events and not from
 * what was drawn: a phone can lag behind the keyboard that long.
 */
function drawnOnce(answer: () => SignInFailure | null | Promise<SignInFailure | null> = () => null) {
  const sent: [string, string][] = [];
  const forms: Form[] = [];
  function Probe() {
    const form = useSignInForm({
      signIn: async (email, password) => {
        sent.push([email, password]);
        return answer();
      },
      announce: () => undefined,
    });
    forms.push(form);
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  const [form] = forms;
  if (!form) throw new Error('The form was not drawn.');
  const type = (field: 'email' | 'password', text: string): void => {
    for (let end = 1; end <= text.length; end += 1) form.bind(field).onChange(text.slice(0, end));
  };
  return { form, sent, type };
}

test('the button right behind the last letter sends all that was typed', async () => {
  const { form, sent, type } = drawnOnce();
  type('email', 'monteur@example.com');
  type('password', 'Richtig-2026');
  await form.submit();
  expect(sent).toEqual([['monteur@example.com', 'Richtig-2026']]);
});

test('a password manager fills each field with one event, in any order', async () => {
  for (const order of [['email', 'password'] as const, ['password', 'email'] as const]) {
    const { form, sent } = drawnOnce();
    const filled = { email: 'monteur@example.com', password: 'Richtig-2026' };
    for (const field of order) form.bind(field).onChange(filled[field]);
    await form.submit();
    expect(sent).toEqual([['monteur@example.com', 'Richtig-2026']]);
  }
});

test('a form that cannot be sent puts the cursor in the first field with a problem', async () => {
  for (const [email, password, field] of [
    ['', '', 'email'],
    ['monteur', 'Richtig-2026', 'email'],
    ['monteur@example.com', '', 'password'],
  ] as const) {
    const { form, sent, type } = drawnOnce();
    const focused: string[] = [];
    form.email.current = { focus: () => focused.push('email') };
    form.password.current = { focus: () => focused.push('password') };
    type('email', email);
    type('password', password);
    await form.submit();
    expect({ focused, sent }).toEqual({ focused: [field], sent: [] });
  }
});

test('after a refusal the email stays, and the next try sends the corrected password', async () => {
  const { form, sent, type } = drawnOnce(() => 'wrong_credentials');
  type('email', 'monteur@example.com');
  type('password', 'falsch');
  await form.submit();
  form.bind('password').onChange('');
  type('password', 'Richtig-2026');
  await form.submit();
  expect(sent).toEqual([
    ['monteur@example.com', 'falsch'],
    ['monteur@example.com', 'Richtig-2026'],
  ]);
});

test('„Go“ and a tap before the next drawing send one sign-in', async () => {
  const held = Promise.withResolvers<null>();
  const { form, sent, type } = drawnOnce(() => held.promise);
  type('email', 'monteur@example.com');
  type('password', 'Richtig-2026');
  const both = [form.submit(), form.submit()];
  held.resolve(null);
  await Promise.all(both);
  expect(sent.length).toBe(1);
});

test('no second sign-in starts while the first one waits for the person to return', async () => {
  const { auth, calls } = scriptedAuth({
    signIn: async () => ({ kind: 'session', tokens: tokensOf(ANNA, 'anna') }),
  });
  const session = createSession({ store: createSessionStore(memoryVault().vault), auth });
  const cut = Promise.withResolvers<Response>();
  let asked = 0;
  const send: typeof fetch = Object.assign(
    async () => {
      asked += 1;
      return asked === 1 ? cut.promise : Response.json(meOf(ANNA));
    },
    { preconnect: () => undefined },
  );
  const client = createFieldSyncClient({
    session,
    app: THIS_APP,
    backendUrl: 'https://server.example.test',
    send,
  });
  // As src/session/phone-session.ts signs in.
  const { form, type } = drawnOnce(async () => {
    await session.signIn('monteur@example.com', 'Richtig-2026');
    await client.checkAccess();
    return null;
  });
  type('email', 'monteur@example.com');
  type('password', 'Richtig-2026');
  const first = form.submit();
  await settled();
  session.setForeground(false);
  cut.reject(new TypeError('Network connection was lost'));
  await settled();
  expect(session.state()).toEqual({ status: 'signedIn', check: 'entering' });
  await form.submit();
  expect(calls).toEqual(['sign in monteur@example.com']);
  session.setForeground(true);
  await first;
  expect(session.state()).toEqual({ status: 'signedIn', check: 'confirmed' });
});

test('the form of the next person holds nothing of the last one', async () => {
  const last = drawnOnce();
  last.type('email', 'monteur@example.com');
  last.type('password', 'Richtig-2026');
  const next = drawnOnce();
  await next.form.submit();
  expect(next.sent).toEqual([]);
});
