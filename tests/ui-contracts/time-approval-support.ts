import type { Page } from '@playwright/test';

/** A second pending session with entries of its own, for bulk and overlapping approvals. */
export async function addSecondSession(page: Page) {
  await page.evaluate(() => {
    const state = window.uiContractTimeApprovals;
    const [session] = state.sessions;
    if (!session?.clockIn || !session.clockOut)
      throw new Error('The fixture starts with one pending session.');
    const entryIds = ['contract-second-in', 'contract-second-out'];
    const [startId = '', endId = ''] = entryIds;
    state.sessions = [
      session,
      {
        ...session,
        id: 'contract-second-session',
        clockIn: { ...session.clockIn, id: startId },
        clockOut: { ...session.clockOut, id: endId },
        entryIds,
      },
    ];
  });
  await page.getByRole('button', { name: 'Anträge aktualisieren', exact: true }).click();
}
