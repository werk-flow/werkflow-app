// Rule test: a dialog capture never waits for the page's network idle while the dialog may hold a frame.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

test('probe: the capture fixture settles the shell only through the plan', () => {
  const fixture = readFileSync(
    resolve(import.meta.dir, '../../../tests/audit/support/acceptance-captures.ts'),
    'utf8',
  );
  expect(fixture).not.toContain('waitForLoadState');
  // The one call of settleLiveShell is the plan's `network-idle` step.
  expect(fixture.match(/settleLiveShell\(/g)).toHaveLength(1);
  expect(fixture).toContain('beforeOpen: () => settleShell(page, shellSettlePlan(view.kind).beforeOpen)');
  expect(fixture).toContain('await settleShell(page, shellSettlePlan(view).whenReady);');
});
