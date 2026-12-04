import { expect, test } from 'bun:test';
import { shellSettlePlan } from '../../../tests/audit/support/acceptance-settle-plan';
import { executeShellSettle } from '../../../tests/audit/support/settle-shell';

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
