import { expect, test } from 'bun:test';
import { shellSettlePlan } from '../../../tests/audit/support/acceptance-settle-plan';
import { executeShellSettle } from '../../../tests/audit/support/settle-shell';

test('a screen without a frame and a dialog’s page before it opens wait for network idle', () => {
  for (const view of ['page', 'tab'] as const) expect(shellSettlePlan(view).whenReady).toBe('network-idle');
  expect(shellSettlePlan('page', '/rechnungen/eingang').whenReady).toBe('network-idle');
  expect(shellSettlePlan('dialog').beforeOpen).toBe('network-idle');
});

for (const view of ['framed-page', 'dialog'] as const) {
  test(`${view} awaits subscription and database readiness before draining catch-up, without network idle`, async () => {
    const calls: string[] = [];
    const subscription = Promise.withResolvers<void>();
    const readiness = Promise.withResolvers<void>();
    let markersPending = false;
    const settling = executeShellSettle(shellSettlePlan(view).whenReady, {
      subscribed: async () => {
        calls.push('subscription');
        await subscription.promise;
        calls.push('subscribed');
      },
      databaseReady: async () => {
        calls.push('readiness');
        await readiness.promise;
        markersPending = true;
        calls.push('ready');
      },
      networkIdle: async () => {
        calls.push('network-idle');
      },
      liveMarkers: async () => {
        calls.push(markersPending ? 'catch-up drained' : 'premature empty drain');
        markersPending = false;
      },
    });
    expect(calls).toEqual(['subscription']);
    subscription.resolve();
    // Let the executor resume from the join, while readiness remains held.
    await subscription.promise;
    await Promise.resolve();
    expect(calls).toEqual(['subscription', 'subscribed', 'readiness']);
    readiness.resolve();
    await settling;
    expect(calls).toEqual(['subscription', 'subscribed', 'readiness', 'ready', 'catch-up drained']);
    expect(markersPending).toBe(false);
  });
}
