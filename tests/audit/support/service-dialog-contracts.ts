import type { Page } from '@playwright/test';

import { expect } from './fixtures';
import { pressKey } from '../../golden/support/steps/interaction';
import {
  expandServiceFormSections,
  serviceDialogForms,
  serviceFormCustomerPicker,
  serviceFormCustomerRequired,
  serviceFormDialog,
  serviceFormHeading,
  serviceFormSave,
  serviceFormTrigger,
} from '../../golden/support/steps/service-area';
import { SHARED_COPY } from '../../golden/support/steps/shared';
import { expectDefined } from '../../../lib/testing/spec-support/expect-defined';

/**
 * Every create dialog of a service list on the phone: Enter submits the form and leads to the missing
 * customer, and the title and the save button stay in view while the body scrolls.
 */
export async function expectServiceDialogContracts(page: Page, route: string): Promise<void> {
  for (const form of serviceDialogForms(route)) {
    await serviceFormTrigger(page, form).click();
    const dialog = serviceFormDialog(page, form);
    const input = dialog.locator(form.input);
    await expect(dialog.locator('form')).toHaveCount(1);
    await expect(serviceFormSave(dialog, form)).toBeEnabled();
    await pressKey(dialog, 'Enter', { into: input });
    // Required business context stays empty, so this proves native submit
    // validation without creating a customer, site, equipment or maintenance row.
    await expect(serviceFormCustomerRequired(dialog)).toBeVisible();
    await expect(serviceFormCustomerPicker(dialog)).toBeFocused();
    await expandServiceFormSections(dialog, form);
    const body = dialog.locator('[data-slot="dialog-body"]');
    const heading = serviceFormHeading(dialog, form);
    const save = serviceFormSave(dialog, form);
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(save).toBeInViewport({ ratio: 1 });
    const before = expectDefined(await save.boundingBox(), 'the save button box before scrolling');
    expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    await body.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(save).toBeInViewport({ ratio: 1 });
    const after = expectDefined(await save.boundingBox(), 'the save button box after scrolling');
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
    await dialog.getByRole('button', { name: SHARED_COPY.action.close, exact: true }).click();
    await expect(dialog).toBeHidden();
  }
}
