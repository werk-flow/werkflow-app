import { expect, mock, test } from 'bun:test';
import { act, createElement } from 'react';
import { packOf } from '../store/fixtures';

// Keep the doubles for the visit's other sections out of the other screens' tests.
if (process.env.PHONE_VISIT_DOCUMENTS !== '1') {
  test('a document opens only while the list that was tapped is shown', () => {
    const child = Bun.spawnSync([process.execPath, 'test', import.meta.path], {
      env: { ...process.env, PHONE_VISIT_DOCUMENTS: '1' },
    });
    expect(child.exitCode, child.stderr.toString()).toBe(0);
  });
} else {
  const { textHost, words } = await import('./fixtures');
  const taps: (() => void)[] = [];
  const openDocument = mock<(jobId: string, id: string, isShown: () => boolean) => Promise<null>>(
    async () => null,
  );
  const empty = () => null;
  mock.module('@/session/phone-session', () => ({ openDocument }));
  mock.module('@/components/facts', () => ({ Facts: empty }));
  mock.module('@/components/material-section', () => ({ MaterialSection: empty }));
  mock.module('@/components/visit-reports', () => ({ VisitReports: empty }));
  mock.module('@/components/ui/banner', () => ({ Banner: empty }));
  mock.module('@/components/ui/check-mark', () => ({ CheckMark: empty }));
  mock.module('@/components/ui/empty-state', () => ({ EmptyState: empty }));
  mock.module('@/components/ui/status-pill', () => ({ StatusPill: empty }));
  mock.module('@/components/visit-section', () => ({
    ListCut: empty,
    VisitList: empty,
    VisitSection: words,
  }));
  mock.module('@/components/ui/list-row', () => ({
    ListRow: ({ label, onPress }: { label: string; onPress: () => void }) => {
      taps.push(onPress);
      return label;
    },
  }));

  test('the list of a visit opened again is another one', async () => {
    const { VisitDetails } = await import('./visit-details');
    const documents = { items: [{ id: 'plan', name: 'Plan.pdf' }], overflow: false };
    const pack = { ...packOf('site'), documents };
    const host = textHost();
    const visit = (key: string) =>
      act(() => host.root.render(createElement(VisitDetails, { key, pack, offline: false })));
    visit('first');
    await act(async () => taps.at(-1)?.());
    const isShown = openDocument.mock.lastCall?.[2];
    expect(isShown?.()).toBe(true);
    visit('again');
    expect(host.text()).toContain('Plan.pdf');
    expect(isShown?.()).toBe(false);
    host.close();
  });
}
