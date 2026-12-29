import { expect, test, type Locator, type Page } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openHydrationFixture } from './open-fixture';

// A component hydrated inside a Suspense boundary runs its mount effects at
// idle priority. While a route transition stays pending, an idle update from
// such an effect waits, and React rebases every later update of the same hook
// on each render. A functional update then yields a new array on every render;
// an effect keyed on it that sets state commits forever. The field work pack's
// instruction card did so after a flash-param `router.replace`, and the main
// thread stayed busy for as long as the page was open.

async function openHydratedPage(
  page: Page,
  name: 'instruction-hydration' | 'auftraege-hydration',
): Promise<void> {
  await openHydrationFixture(page, name, () => {
    const commits = { count: 0 };
    Object.assign(window, {
      hydrationCommits: commits,
      // React reports every root commit to an installed DevTools hook, in production builds too.
      __REACT_DEVTOOLS_GLOBAL_HOOK__: {
        supportsFiber: true,
        inject: () => 1,
        checkDCE: () => undefined,
        onCommitFiberRoot: () => {
          commits.count += 1;
        },
        onCommitFiberUnmount: () => undefined,
        onPostCommitFiberRoot: () => undefined,
      },
    });
  });
  // The boundary hydrated, and its mount effect started the pending transition.
  await expect(page).toHaveTitle('Route wird geladen');
}

// Once the change is on screen, the page commits nothing more for thirty
// animation frames. The loop committed thousands of times per second.
async function expectSettledAfterChange(page: Page, changed: Locator): Promise<void> {
  await page.evaluate(() => window.hydrationContract.change());
  await expect(changed).toBeVisible();
  const commitsAfterSettle = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const counter = window.hydrationCommits;
        const start = counter.count;
        let frames = 0;
        const onFrame = (): void => {
          frames += 1;
          if (frames === 30) resolve(counter.count - start);
          else requestAnimationFrame(onFrame);
        };
        requestAnimationFrame(onFrame);
      }),
  );
  expect(commitsAfterSettle, 'React commits after the change settled').toBe(0);
}

test('a hydrated instruction list settles after a server refresh during a pending route transition', async ({
  page,
}) => {
  await openHydratedPage(page, 'instruction-hydration');
  await expectSettledAfterChange(
    page,
    page.getByRole('main').getByText('Absperrventil prüfen (aktualisiert)'),
  );
});

test('a tick shows at once, keeps the keyboard, takes no second press and comes back when it is refused', async ({
  page,
}) => {
  const css = process.env.WERKFLOW_UI_CONTRACT_CSS;
  if (!css) throw new Error('Run through bun tests/ui-contracts/run.ts.');
  await page.setViewportSize({ width: 375, height: 812 });
  await openHydratedPage(page, 'instruction-hydration');
  await page.addStyleTag({ path: css });
  const step = page.getByRole('checkbox', { name: 'Absperrventil prüfen' });
  const row = page.getByRole('main').getByTestId('job-instruction-item');
  await expect(step).not.toBeChecked();
  // The words tick too, on a target a glove hits.
  const target = await row.locator('label').boundingBox();
  expect(target?.height, 'height of the tick target on the phone').toBeGreaterThanOrEqual(44);
  const cutOff = await row.evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(cutOff, 'width of the long note beyond its row').toBe(0);

  await step.focus();
  await page.keyboard.press('Space');
  await expect(step).toBeChecked();
  await expectHeldWrite(page, 'toggleJobInstructionItemCompletion');
  await expect(row.getByRole('status', { name: 'Wird gespeichert' })).toBeVisible();
  await expect(step).toBeFocused();
  await page.keyboard.press('Space');
  await expect(step).toBeChecked();
  await expectHeldWrite(page, 'toggleJobInstructionItemCompletion');

  await answerHeldWrite(page, 'instruction_predecessor_incomplete');
  await expect(page.getByRole('alert')).toContainText('Schließe zuerst alle vorausgehenden Schritte ab.');
  await expect(step).not.toBeChecked();
  await expect(step).toBeEnabled();
  await expect(step).toBeFocused();
});

test('a tick pressed while the page starts still counts', async ({ page }) => {
  await openHydrationFixture(page, 'instruction-hydration', () => {
    // Runs once the server's markup is in the page and before React's first work on it.
    const observer = new MutationObserver(() => {
      const box = document.querySelector<HTMLInputElement>('input[type="checkbox"]');
      if (!box) return;
      observer.disconnect();
      box.click();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await expectHeldWrite(page, 'toggleJobInstructionItemCompletion');
  await expect(page.getByRole('checkbox', { name: 'Absperrventil prüfen' })).toBeChecked();
});

test('a tick pressed before the script runs leaves the box as open as its row', async ({ page }) => {
  await openHydrationFixture(page, 'instruction-hydration', () => {
    // Presses once the server's markup is in the page and before React knows of it.
    const root = document.getElementById('hydration-root');
    const markup = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    if (!root || !markup) throw new Error('The hydration root is missing.');
    Object.defineProperty(root, 'innerHTML', {
      configurable: true,
      set(html: string) {
        markup.set?.call(root, html);
        root.querySelector<HTMLInputElement>('input[type="checkbox"]')?.click();
      },
    });
  });
  await expect(page).toHaveTitle('Route wird geladen');
  const step = page.getByRole('checkbox', { name: 'Absperrventil prüfen' });
  await expect(step).not.toBeChecked();
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([]);
  await step.click();
  await expectHeldWrite(page, 'toggleJobInstructionItemCompletion');
  await expect(step).toBeChecked();
});

test('a list that arrives while a tick is saved does not take the tick back', async ({ page }) => {
  await openHydratedPage(page, 'instruction-hydration');
  const step = page.getByRole('checkbox', { name: /^Absperrventil prüfen/ });
  await step.click();
  await expectHeldWrite(page, 'toggleJobInstructionItemCompletion');
  // As the answer to a tick just before brings it: the server's list without this one.
  await page.evaluate(() => window.hydrationContract.change());
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(step).toBeChecked();
  await answerHeldWrite(page, 'toggle_failed');
  await expect(step).not.toBeChecked();
});

test('the list read after a refusal does not take back a tick made since', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractInstructionPage = { twoSteps: true };
  });
  await openHydratedPage(page, 'instruction-hydration');
  const first = page.getByRole('checkbox', { name: 'Absperrventil prüfen' });
  await page.getByRole('checkbox', { name: 'Leitung entleeren' }).click();
  await expectHeldWrite(page, 'toggleJobInstructionItemCompletion');
  await answerHeldWrite(page, 'instruction_predecessor_incomplete');
  await expect(page.getByRole('alert')).toContainText('Schließe zuerst alle vorausgehenden Schritte ab.');
  await first.click();
  await expectHeldWrite(page, 'toggleJobInstructionItemCompletion', 'toggleJobInstructionItemCompletion');
  await answerHeldWrite(page, null);
  await expect(page.getByRole('status', { name: 'Wird gespeichert' })).toHaveCount(0);
  await page.evaluate(() => window.uiContractReleaseInstructionRead());
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(first).toBeChecked();
});

test('a refused move takes back the order, not a tick still being saved', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractInstructionPage = { office: true, twoSteps: true };
  });
  await openHydratedPage(page, 'instruction-hydration');
  const order = () =>
    page.getByRole('checkbox').evaluateAll((boxes) => boxes.map((box) => box.getAttribute('aria-label')));
  await page
    .getByTestId('job-instruction-item')
    .filter({ has: page.getByRole('checkbox', { name: 'Absperrventil prüfen' }) })
    .getByRole('button', { name: 'Schritt nach unten verschieben' })
    .click();
  await expectHeldWrite(page, 'reorderJobInstructionItems');
  await expect.poll(order).toEqual(['Leitung entleeren', 'Absperrventil prüfen']);
  // The tick takes the one place for a held write, so the move's answer is kept here.
  const answerMove = await page.evaluateHandle(() => window.uiContractWrites.answer);
  const step = page.getByRole('checkbox', { name: 'Leitung entleeren' });
  await step.click();
  await expectHeldWrite(page, 'reorderJobInstructionItems', 'toggleJobInstructionItemCompletion');
  await answerMove.evaluate((answer) => answer?.('reorder_failed'));
  await expect(page.getByRole('alert')).toContainText(
    'Die Reihenfolge der Schritte konnte nicht gespeichert werden.',
  );
  await expect.poll(order).toEqual(['Absperrventil prüfen', 'Leitung entleeren']);
  await expect(step).toBeChecked();
});

test('what the office types after a refused edit stays when the list is read again', async ({ page }) => {
  await page.addInitScript(() => {
    window.uiContractInstructionPage = { office: true, twoSteps: true };
  });
  await openHydratedPage(page, 'instruction-hydration');
  const field = page
    .getByTestId('job-instruction-item')
    .filter({ has: page.getByRole('checkbox', { name: 'Absperrventil prüfen' }) })
    .getByRole('textbox', { name: 'Schritt bearbeiten' });
  await field.fill('Erster Versuch');
  await field.press('Enter');
  await expectHeldWrite(page, 'updateJobInstructionItemContent');
  await answerHeldWrite(page, 'update_failed');
  await expect(page.getByRole('alert')).toContainText('Der Schritt konnte nicht gespeichert werden.');
  await field.fill('Zweiter Versuch');
  await page.evaluate(() => window.uiContractReleaseInstructionRead());
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(field).toHaveValue('Zweiter Versuch');
});

test('a hydrated Aufträge list settles after an own-action echo during a pending route transition', async ({
  page,
}) => {
  await openHydratedPage(page, 'auftraege-hydration');
  await expectSettledAfterChange(
    page,
    page.getByRole('status', { name: 'Eigene Änderung' }).getByText('übernommen, 0 Projekte'),
  );
});

test('the server page stays while its code is under way and something above it changes', async ({ page }) => {
  await openHydrationFixture(page, 'late-code-hydration');
  const field = page.getByRole('textbox', { name: 'Neuen Schritt eingeben' });
  await expect(field).toBeDisabled();

  await page.evaluate(() => window.hydrationContract.change());
  await expect(page.getByRole('status', { name: 'Verbindung', exact: true })).toHaveText('verbunden');
  await expect(field).toBeVisible();

  await page.evaluate(() => window.hydrationContract.codeArrives?.());
  await field.fill('Ventile beschriften');
  await expect(field).toHaveValue('Ventile beschriften');
  await expect(page.getByRole('status', { name: 'Verbindung der Seite' })).toHaveText('verbunden');
});
