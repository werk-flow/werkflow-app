import { expect, type Locator, type Page } from '@playwright/test';
import { INVENTORY_MOVEMENT_TYPE_LABELS } from '../../../../lib/inventory/types';
import { inventoryRow } from './inventory';
import { expectBannerAfter, listEntry } from './shared';

export const TRANSFER_TOTAL_UNCHANGED = 'Der Gesamtbestand bleibt gleich.';

/** A field of the paired-stock booking, owned here rather than by a broad shared fixture. */
export function transferField(dialog: Locator, field: 'from' | 'to' | 'quantity' | 'note'): Locator {
  return dialog.locator(`#transfer-${field}`);
}

/** Opens the transfer on a stock row, with its source place already selected. */
export async function openStockTransfer(page: Page, itemName: string): Promise<Locator> {
  await inventoryRow(page, itemName).getByRole('button', { name: 'Umlagern', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Bestand umlagern', exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Books the shown pair once, then waits for its confirmation and closed form. */
export async function bookStockTransfer(page: Page, dialog: Locator): Promise<void> {
  await expectBannerAfter(page, 'Der Bestand wurde umgelagert.', () =>
    dialog.getByRole('button', { name: 'Umlagern', exact: true }).click(),
  );
  await expect(dialog).toHaveCount(0);
}

/** The first booked transfer side, in the desktop table or the phone cards. */
export function transferHistoryEntry(page: Page, itemName: string): Locator {
  return listEntry(page, { hasText: itemName })
    .filter({ hasText: INVENTORY_MOVEMENT_TYPE_LABELS.transfer_out })
    .first();
}
