import { expect, type Locator, type Page } from '@playwright/test';
import { assertWorkspaceTestLock } from '@/lib/testing/runner/workspace-test-lock';
import { loadContractBundle } from './open-fixture';

export async function openCalendarContract(
  page: Page,
  fixture: 'calendar-board' | 'calendar-day' | 'calendar-month',
): Promise<void> {
  assertWorkspaceTestLock();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route('http://localhost/ui-contracts', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<html lang="de"><body><div id="root"></div></body></html>',
    }),
  );
  await page.goto('http://localhost/ui-contracts');
  // The app's compiled stylesheet: the hour axis, lanes and handles need real geometry.
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Calendar contracts require the compiled application stylesheet.');
  await page.addStyleTag({ path: css });
  await page.evaluate((name) => {
    window.uiContractFixture = name;
  }, fixture);
  await loadContractBundle(page);
}

/** The fixture's calendar region; every lookup below scopes from it or from the portal root. */
function view(page: Page): Locator {
  return page.getByRole('region', { name: 'Kalenderansicht' });
}

export function card(page: Page, title: string): Locator {
  return view(page).locator('[data-calendar-card]').filter({ hasText: title });
}

export function boardRowCard(page: Page, employeeRecordId: string, title: string): Locator {
  return view(page)
    .locator(`[data-board-row="${employeeRecordId}"] [data-calendar-card]`)
    .filter({ hasText: title });
}

export function boardCell(page: Page, employeeRecordId: string, dateIso: string): Locator {
  return view(page).locator(
    `[data-board-row="${employeeRecordId}"] [data-board-cell][data-date="${dateIso}"]`,
  );
}

export function boardHighlight(page: Page): Locator {
  return view(page).locator('[data-board-highlight]');
}

export function dayTimeline(page: Page, userId: string): Locator {
  return view(page).locator(`[data-day-row-user="${userId}"] [data-day-timeline]`);
}

export function monthDay(page: Page, dateIso: string): Locator {
  return view(page).locator(`[data-month-day="${dateIso}"]`);
}

export function monthCell(page: Page, dateIso: string): Locator {
  return view(page).locator(`[data-month-cell="${dateIso}"]`);
}

export function monthDayPopover(page: Page, dateIso: string): Locator {
  return page.locator(`[data-month-day-popover="${dateIso}"]`);
}

/** A day's cell in the week grid's head. */
export function boardHead(page: Page, dateIso: string): Locator {
  return view(page).locator(`[data-board-column="${dateIso}"]`);
}

/** The region that scrolls the week grid both ways. */
export function boardScroller(page: Page): Locator {
  return page.locator('[data-calendar-scroll-container]');
}

/** A person's row of the loading week; hidden from assistive technology, so found by its attributes. */
export function loadingRow(loading: Locator, index: number): Locator {
  return loading.locator('[role="rowgroup"] > [role="row"]').nth(index);
}

/** The engine's ghost lives in the provider's portal, outside the region. */
export function dragGhost(page: Page): Locator {
  return page.locator('[data-calendar-drag-ghost]');
}

export function isDragging(page: Page): Locator {
  return page.locator('body.is-dragging');
}

/** The trailing resize handle of a card; the card exposes its handles positionally by design. */
export function trailingResizeHandle(cardLocator: Locator): Locator {
  return cardLocator.locator('[role="presentation"]').last();
}

export async function writeCount(page: Page): Promise<number> {
  return page.evaluate(() => window.calendarWriteContract.calls.length);
}

/** Presses on `from`, crosses the 5 px threshold, moves to `to` in steps, releases. */
export async function dragPointer(
  page: Page,
  from: Locator,
  to: Locator,
  options: { release?: boolean; moves?: number; beforeRelease?: () => Promise<void> } = {},
): Promise<void> {
  const source = await from.boundingBox();
  const target = await to.boundingBox();
  if (!source || !target) throw new Error('Drag source or target has no layout.');
  const startX = source.x + Math.min(20, source.width / 2);
  const startY = source.y + source.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 8, startY, { steps: 2 });
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, {
    steps: options.moves ?? 10,
  });
  await options.beforeRelease?.();
  if (options.release !== false) await page.mouse.up();
}

/** Presses on a card, crosses the threshold and moves to an absolute point without releasing. */
export async function beginDragToPoint(
  page: Page,
  from: Locator,
  point: { x: number; y: number },
): Promise<void> {
  const source = await from.boundingBox();
  if (!source) throw new Error('Drag source has no layout.');
  const startX = source.x + 20;
  const startY = source.y + source.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 10, startY, { steps: 2 });
  await page.mouse.move(point.x, point.y, { steps: 8 });
}

/** Drags a resize handle by `deltaPx` and releases. */
export async function dragHandleBy(page: Page, handle: Locator, deltaPx: number): Promise<void> {
  const bounds = await handle.boundingBox();
  if (!bounds) throw new Error('The resize handle has no layout.');
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 8, y, { steps: 2 });
  await page.mouse.move(x + deltaPx, y, { steps: 6 });
  await page.mouse.up();
}

export function saving(page: Page): Locator {
  return page.getByLabel('Laufende Speicherung');
}

export async function expectBanner(page: Page, text: string): Promise<void> {
  await expect(page.getByRole('alert').getByText(text, { exact: false })).toBeVisible();
}

/**
 * The open write is refused with a warning, and the confirmed one with another warning, because the planning
 * situation changed meanwhile. `from` sends the confirmation with Enter. A second Enter must not confirm the
 * new warning with the old reason; `confirm`, pressed on purpose, does.
 */
export async function expectNewWarningUnconfirmed(
  page: Page,
  dialog: Locator,
  { from, confirm }: { from: Locator; confirm: Locator },
): Promise<void> {
  const [first, second] = [
    'Überschneidet sich mit Kessel tauschen.',
    'Ist an diesem Tag im Urlaub.',
  ] as const;
  const confirmed = (index: number): Promise<unknown> =>
    page.evaluate((at) => window.calendarWriteContract.calls[at]?.input, index);
  await expect.poll(() => writeCount(page)).toBe(1);
  await page.evaluate((text) => window.calendarWriteContract.warn(0, 'planning_warning', text), first);
  await expect(dialog.getByText(first)).toBeVisible();
  await dialog.getByRole('textbox', { name: /Begründung/ }).fill('Der Kunde wartet auf die Heizung');
  await from.press('Enter');
  await expect.poll(() => writeCount(page)).toBe(2);
  expect(await confirmed(1)).toMatchObject({ assessmentFingerprint: first });

  await page.evaluate((text) => window.calendarWriteContract.warn(1, 'stale_assessment', text), second);
  await expect(dialog.getByText(second)).toBeVisible();
  await expect(dialog).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(confirm).toBeEnabled();
  expect(await writeCount(page)).toBe(2);

  await confirm.press('Enter');
  await expect.poll(() => writeCount(page)).toBe(3);
  expect(await confirmed(2)).toMatchObject({ assessmentFingerprint: second });
}
