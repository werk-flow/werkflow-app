import type { ActionResult } from '@/lib/action-result';
import { isJsonRecord } from '@/lib/supabase/json';
import { z } from '@/lib/zod';

export type OmdFailureCode =
  | 'connection_unavailable'
  | 'unsafe_endpoint'
  | 'unsupported_version'
  | 'invalid_input'
  | 'timeout'
  | 'network_error'
  | 'access_denied'
  | 'throttled'
  | 'not_found'
  | 'alternative_product'
  | 'successor_product'
  | 'ambiguous_product'
  | 'inactive_product'
  | 'redirect_refused'
  | 'provider_error'
  | 'empty_response'
  | 'response_too_large'
  | 'invalid_token'
  | 'invalid_product'
  | 'article_mismatch'
  | 'price_on_request'
  | 'missing_price'
  | 'invalid_amount'
  | 'unknown_unit'
  | 'unsupported_currency';

// Read the public 1.1.0 definition, without vendoring it:
// https://github.com/LandrixSoftware/OpenMasterdata-for-Delphi/tree/main/Documentation/OpenMasterdata%201.1.0
// A response is one product. Prices each state their own decimal amount, currency,
// quantity basis and unit. Only the consumed fields are validated; additions are ignored.
/** PostgreSQL text holds no NUL character, so an answer that carries one is unreadable. */
const storable = (value: string) => !value.includes('\u0000');
const text = z.string().trim().max(200).refine(storable);
const priceSchema = z.object({
  value: z.string().max(40).refine(storable),
  currency: text,
  basis: z.literal([1, 10, 100, 1000]),
  quantityUnit: text,
});
const pricesSchema = z.preprocess(
  (value) => {
    if (!isJsonRecord(value) || value.netPrice == null) return value;
    // A present net price is authoritative. Never fall back from a broken net
    // price, and never let an unused list price prevent a valid net price.
    return {
      netPrice: value.netPrice,
      ...(value.rawMaterial !== undefined ? { rawMaterial: value.rawMaterial } : {}),
    };
  },
  z.object({
    netPrice: priceSchema.nullish(),
    listPrice: priceSchema.nullish(),
    rawMaterial: z.array(z.unknown()).optional(),
  }),
);
const productSchema = z.object({
  supplierPid: z.string().min(1).max(200).refine(storable),
  gtin: text.nullish(),
  basic: z.object({
    productShortDescr: z.string().trim().min(1).max(500).refine(storable),
    priceOnDemand: z.boolean(),
    mainCommodityGroupId: text.nullish(),
    commodityGroupId: text.nullish(),
    matchcode: text.nullish(),
  }),
  descriptions: z
    .object({
      shorttext1: z.string().trim().max(500).refine(storable).nullish(),
      shorttext2: z.string().trim().max(500).refine(storable).nullish(),
    })
    .nullish(),
  prices: pricesSchema.nullish(),
});
export type OmdProduct = z.infer<typeof productSchema>;

/** Parse the data packages we use, ignoring unrequested and future fields. */
export function parseOmdProduct(value: unknown): ActionResult<{ product: OmdProduct }, OmdFailureCode> {
  const parsed = productSchema.safeParse(value);
  return parsed.success
    ? { success: true, product: parsed.data }
    : { success: false, error: 'invalid_product' };
}
