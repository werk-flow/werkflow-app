import { expect, mock, test } from 'bun:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NOT_ON_PHONE, PACK_FAILED } from '../visit-messages';

if (process.env.PHONE_ACCESS !== '1') {
  test('a visit waits for membership without leaving a loading screen after a failed check', () => {
    const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, PHONE_ACCESS: '1' },
    });
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
} else {
  let check = 'offline';
  let known = false;
  const view = ({ children }: { children: ReactNode }) => children;
  mock.module('@/components/screen-header', () => ({ STACK_OPTIONS: {} }));
  mock.module('@/components/ui/screen', () => ({ Screen: view }));
  mock.module('@/components/ui/text', () => ({ Text: view }));
  mock.module('react-native', () => ({ View: view, StyleSheet: { create: Object } }));
  mock.module('@/session/phone-session', () => ({
    useHasOrganization: () => known,
    useSessionState: () => ({ status: 'signedIn', check }),
  }));
  type Layout = (input: { route: { name: string }; children: ReactNode }) => ReactNode;
  type Route = { props: { name: string } };
  const Stack = ({ screenLayout, children }: { screenLayout?: Layout; children: Route[] }) =>
    children
      .map(({ props: route }) => screenLayout?.({ route, children: route.name }) ?? route.name)
      .map((child, index) => createElement('div', { key: index }, child));
  mock.module('expo-router', () => ({ Stack: Object.assign(Stack, { Screen: view }) }));
  const { default: HeuteStack } = await import('../app/(app)/(heute)/_layout');
  test('the session notice can retry before any visit route waits for local work', () => {
    const render = () => renderToStaticMarkup(createElement(HeuteStack));
    expect(render()).toContain('index');
    expect(render()).not.toContain('einsatz/');
    expect(render()).toContain(NOT_ON_PHONE);
    check = 'failed';
    expect(render()).toContain(PACK_FAILED);
    known = true;
    expect(render()).toContain('einsatz/[jobId]');
  });
}
