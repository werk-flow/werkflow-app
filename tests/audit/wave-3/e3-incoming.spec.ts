import { purchasingCredit } from '../support/incoming-credit';
import { expect, test } from '../support/fixtures';
import { dismissDialog } from '../../golden/support/steps/interaction';
import {
  nextSupplierRegistration,
  incomingUploadCopy,
  acceptDuplicate,
  offerDuplicate,
  uploadLayer,
} from '../support/invoice-steps';

test('Büro receives an invoice and takes a duplicate with a reason @AUDIT-W3', async ({
  bueroPage: page,
  world,
}) => {
  await page.goto('/rechnungen/eingang');
  const [original, accept] = await Promise.all([
    nextSupplierRegistration(page, world.orgId),
    offerDuplicate(page),
  ]);
  await expect(uploadLayer(page)).toContainText(incomingUploadCopy.pending);
  await accept.click();
  const [copy] = await Promise.all([nextSupplierRegistration(page, world.orgId), acceptDuplicate(page)]);
  await expect(uploadLayer(page)).toContainText(incomingUploadCopy.accepted);
  expect(copy.supplier_invoice_id).not.toBe(original.supplier_invoice_id);
  expect(copy.duplicate_of_ids).toEqual([original.supplier_invoice_id]);
  expect(copy.reason).toBe(incomingUploadCopy.reason);
  await dismissDialog(uploadLayer(page));
  await expect(page.getByRole('main')).toContainText(incomingUploadCopy.copy);
});

test('Büro approves a higher price on a part delivery and assigns the credit at the reviewed balance @AUDIT-W3', async ({
  bueroPage,
  world,
}) => {
  await purchasingCredit(bueroPage, world);
});
