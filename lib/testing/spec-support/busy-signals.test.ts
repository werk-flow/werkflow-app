// Rule test: the browser settle steps wait on the app's busy attributes only.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  BUSY_SIGNAL_SELECTOR,
  type BusyElementFacts,
  describeBusyElements,
  ROUTE_REFRESH_SIGNAL,
  UNCONFIRMED_LAYER_SIGNAL,
} from './busy-signals';

const ROOT = join(import.meta.dir, '../../..');
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');

test('the registry primitives set the attributes the selector names', () => {
  expect(read('components/ui/skeleton.tsx')).toContain('data-slot="skeleton"');
  expect(read('components/ui/spinner.tsx')).toContain('data-slot="spinner"');
  expect(read('components/ui/button.tsx')).toMatch(/aria-busy=\{busy/);
  expect(read('components/ui/refresh-button.tsx')).toContain('markRouteRefresh(holder, true)');
  expect(read('hooks/use-realtime-router-refresh.ts')).toContain('markRouteRefresh(queuedHolder, true)');
  for (const primitive of ['list-row', 'table', 'card', 'inline-pending'])
    expect(read(`components/ui/${primitive}.tsx`)).toContain('{...unconfirmedMarker(');
  expect(read('components/ui/pending-row.tsx')).toMatch(/^\s+unconfirmed\r?$/m);
  expect(read('hooks/use-optimistic-list.ts')).toContain('markUnconfirmedLayer(holder, true)');
});

test('settled and the visual settle wait on the shared selector, never on a class or a local list', () => {
  const reader = read('tests/golden/support/busy-elements.ts');
  expect(reader).toContain('selector: BUSY_SIGNAL_SELECTOR');
  expect(reader).toContain('routeRefresh: ROUTE_REFRESH_SIGNAL');
  expect(reader).toContain('unconfirmedLayer: UNCONFIRMED_LAYER_SIGNAL');
  for (const source of [reader, read('tests/golden/support/steps/interaction.ts')])
    expect(source).not.toMatch(/'\[aria-busy|"\[aria-busy/);
  const visual = read('tests/audit/support/visual-references.ts');
  expect(visual).toMatch(/export async function settlePage[\s\S]*?await settled\(page\);/);
  expect(visual).not.toMatch(/animate-(pulse|spin)/);
});

const bareSkeleton: BusyElementFacts = {
  tag: 'div',
  role: '',
  signals: ['skeleton'],
  name: '',
  region: 'main',
};

// tests/ui-contracts/busy-elements.spec.ts proves what tests/golden/support/busy-elements.ts collects in a page.
