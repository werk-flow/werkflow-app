import { expect, test } from '@playwright/test';
import { answerHeldWrite, expectHeldWrite, openContractFixture } from './open-fixture';

for (const [kind, name] of [
  ['rename', 'Umbenennen'],
  ['copy', 'Kopieren'],
] as const) {
  test(`a document row accepts another ${kind} after Back when the answer arrived while hidden`, async ({
    page,
  }) => {
    await openContractFixture(page, 'document-row-actions');
    const action = page.getByRole('button', { name });
    await action.click();
    await expectHeldWrite(page, kind);
    await expect(action).toBeDisabled();

    await page.getByRole('button', { name: 'Seite verlassen' }).click();
    await expect(action).toBeHidden();
    await answerHeldWrite(page, null);
    await page.getByRole('button', { name: 'Zurück' }).click();

    await expect(action).toBeEnabled();
    if (kind === 'copy') await expect(page.getByRole('status')).toHaveText('Kopiert');
    await action.click();
    await expectHeldWrite(page, kind, kind);
  });
}
