import { expect, type Page } from '@playwright/test';

import type { EquipmentFieldProjection } from '../../../../lib/installed-equipment/types';
import { serviceEditButton } from './service';
import { SHARED_COPY } from './shared';

/** Edits the facts the assigned technician sees on the Anlage card. */
export async function updateEquipmentFieldFacts(
  page: Page,
  facts: Pick<
    EquipmentFieldProjection,
    'name' | 'manufacturer' | 'model' | 'locationDetail' | 'sourceNumber'
  >,
  beforeSubmit: () => void | Promise<void>,
): Promise<void> {
  await serviceEditButton(page).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(SHARED_COPY.field.name).fill(facts.name);
  await dialog.getByLabel('Hersteller', { exact: true }).fill(facts.manufacturer ?? '');
  await dialog.getByLabel('Modell', { exact: true }).fill(facts.model ?? '');
  await dialog.getByLabel('Position am Einsatzort', { exact: true }).fill(facts.locationDetail ?? '');
  await dialog.getByLabel('Nummer im Altsystem', { exact: true }).fill(facts.sourceNumber ?? '');
  await dialog.getByLabel('Grund der Änderung').fill('Typenschild vor Ort geprüft');
  await beforeSubmit();
  await dialog.getByRole('button', { name: SHARED_COPY.action.save, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}
