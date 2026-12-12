import type { ActionResult } from '@/lib/action-result';
import { lineAmountCents } from '../line-amount';
import type { StagedImportLine } from '../wholesaler-import-schemas';
import type { OmdFailureCode, OmdProduct } from './product';
import { mapTradeUnitCode } from '../trade-unit-codes';

/** A valid answer ready for the existing wholesaler preview, never a database write. */
export function stageOmdProduct(product: OmdProduct): ActionResult<
  {
    line: StagedImportLine;
    hasRawMaterialSurcharge: boolean;
  },
  OmdFailureCode
> {
  if (product.basic.priceOnDemand) return { success: false, error: 'price_on_request' };
  const price = product.prices?.netPrice ?? product.prices?.listPrice;
  if (!price) return { success: false, error: 'missing_price' };
  if (price.currency !== 'EUR') return { success: false, error: 'unsupported_currency' };
  const mapped = mapTradeUnitCode(price.quantityUnit);
  if (!mapped.success) return mapped;
  // Reuse the one integer rounding rule. Three decimal places are accepted so a
  // sub-cent amount is rounded once; a negative catalog price is refused.
  if (!/^\d{1,15}(?:\.\d{1,3})?$/.test(price.value)) return { success: false, error: 'invalid_amount' };
  const decimal = price.value.replace(/^0+(?=\d)/, '');
  if ((decimal.split('.')[0]?.length ?? 0) > 9) return { success: false, error: 'invalid_amount' };
  const cents = lineAmountCents(decimal, 100, 1);
  if (cents > 2_147_483_647) return { success: false, error: 'invalid_amount' };
  return {
    success: true,
    hasRawMaterialSurcharge: (product.prices?.rawMaterial?.length ?? 0) > 0,
    line: {
      ordinal: 0,
      kind: 'article',
      file_name: 'OMD',
      line_number: 0,
      article_number: product.supplierPid,
      name: product.descriptions?.shorttext1 || product.basic.productShortDescr,
      name_addition: product.descriptions?.shorttext2 || null,
      unit_text: mapped.unit,
      price_quantity: price.basis,
      price_kind: product.prices?.netPrice ? 'net' : 'list',
      price_cents: cents,
      ean: product.gtin ?? null,
      main_product_group: product.basic.mainCommodityGroupId ?? null,
      product_group: product.basic.commodityGroupId ?? null,
      matchcode: product.basic.matchcode ?? null,
      rebate_group: null,
      reason_code: null,
      reason: null,
    },
  };
}
