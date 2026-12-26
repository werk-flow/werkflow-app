import { expect, test } from '../support/fixtures';
import { dismissDialog } from '../../golden/support/steps/interaction';
import { incomingUploadCopy, acceptDuplicate, offerDuplicate, uploadLayer } from '../support/invoice-steps';

test('Büro receives an invoice and takes a duplicate with a reason @AUDIT-W3', async ({
  bueroPage: page,
}) => {
  await page.goto('/rechnungen/eingang');
  const accept = await offerDuplicate(page);
  await expect(uploadLayer(page)).toContainText(incomingUploadCopy.pending);
  await accept.click();
  await acceptDuplicate(page);
  await expect(uploadLayer(page)).toContainText(incomingUploadCopy.accepted);
  await dismissDialog(uploadLayer(page));
  await expect(page.getByRole('main')).toContainText(incomingUploadCopy.copy);
});
