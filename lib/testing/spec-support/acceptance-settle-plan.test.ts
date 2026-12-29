// Rule test: a dialog capture never waits for the page's network idle while the dialog may hold a frame.
import { expect, test } from 'bun:test';
import { shellSettlePlan } from '../../../tests/audit/support/acceptance-settle-plan';

// werk-flow/werkflow-planning#757: the offer preview's PDF frame took the
// page's network idle away for good after its first idle tick, so a dialog
// capture that waited for it between its light and dark image timed out
// after 60 s. The shell settles before the trigger is pressed instead.

test('no page-wide network idle while a dialog frame exists: a dialog settles the shell before it opens and waits on the live markers once open', () => {
  expect(shellSettlePlan('dialog')).toEqual({ beforeOpen: 'network-idle', whenReady: 'live-markers' });
});

test('a page or a tab holds no dialog frame and settles the shell, network idle included, once it shows', () => {
  for (const view of ['page', 'tab'] as const)
    expect(shellSettlePlan(view)).toEqual({ beforeOpen: null, whenReady: 'network-idle' });
});

test('a page with the Musterangebot frame waits on live markers, never page-wide network idle', () => {
  expect(shellSettlePlan('framed-page')).toEqual({ beforeOpen: null, whenReady: 'live-markers' });
});

test('ordinary page captures recognize the document-settings PDF frame from their route', () => {
  expect(shellSettlePlan('page', '/einstellungen/dokumente')).toEqual({
    beforeOpen: null,
    whenReady: 'live-markers',
  });
});

test('the incoming PDF may mount after the first frame check, but its list still waits for network idle', () => {
  expect(shellSettlePlan('page', '/rechnungen/eingang/48e46748-c2f4-4454-8e93-ff9255195e1d')).toEqual({
    beforeOpen: null,
    whenReady: 'live-markers',
  });
  expect(shellSettlePlan('page', '/rechnungen/eingang').whenReady).toBe('network-idle');
});
