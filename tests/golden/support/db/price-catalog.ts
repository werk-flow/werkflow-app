import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { createAdminClient } from './shared';

/**
 * A Leistung with its first price and, optionally, later prices, written as
 * the office's create and price actions write them. Returns the Leistung id.
 */
export async function seedLeistung(input: {
  orgId: string;
  actorId: string;
  leistungNumber: string;
  name: string;
  description?: string;
  kind?: 'arbeit' | 'anfahrt' | 'pauschale' | 'gebuehr' | 'fremdleistung';
  unit?: string;
  prices: readonly [
    { validFrom: string; salePriceCents: number; costRateCents: number | null },
    ...{ validFrom: string; salePriceCents: number; costRateCents: number | null }[],
  ];
}): Promise<string> {
  const admin = createAdminClient();
  const [first, ...later] = input.prices;
  const { data, error } = await admin.rpc(
    'create_leistung',
    rpcArgs('create_leistung', {
      p_organization_id: input.orgId,
      p_actor_id: input.actorId,
      p_leistung_number: input.leistungNumber,
      p_name: input.name,
      p_description: input.description ?? '',
      p_kind: input.kind ?? 'arbeit',
      p_unit: input.unit ?? 'hour',
      p_tax_rate_basis_points: 1900,
      p_valid_from: first.validFrom,
      p_sale_price_cents: first.salePriceCents,
      p_cost_rate_cents: first.costRateCents,
    }),
  );
  if (error || !data) throw new Error(`Failed to seed Leistung: ${error?.message ?? 'no id'}`);
  for (const price of later) {
    const inserted = await admin.from('leistung_price_versions').insert({
      organization_id: input.orgId,
      leistung_id: data,
      valid_from: price.validFrom,
      sale_price_cents: price.salePriceCents,
      cost_rate_cents: price.costRateCents,
      created_by: input.actorId,
    });
    if (inserted.error) throw new Error(`Failed to seed a Leistung price: ${inserted.error.message}`);
  }
  return data;
}

/** A Paket line as the office's save takes it (save_offer_package). */
type SeedPackageLine =
  | { kind: 'leistung'; leistungId: string; quantity: string }
  | { kind: 'article'; articleId: string; quantity: string }
  | {
      kind: 'free';
      name: string;
      description: string;
      unit: string;
      quantity: string;
      unitPriceCents: number;
      taxRateBasisPoints: 0 | 700 | 1900;
    };

/** A Leistungspaket with its first version, written as the office's save writes it. Returns the Paket id. */
export async function seedPackage(input: {
  orgId: string;
  actorId: string;
  name: string;
  lines: [SeedPackageLine, ...SeedPackageLine[]];
}): Promise<string> {
  const { data, error } = await createAdminClient().rpc(
    'save_offer_package',
    rpcArgs('save_offer_package', {
      p_actor_id: input.actorId,
      p_organization_id: input.orgId,
      p_package_id: null,
      p_expected_version: 0,
      p_attempt_key: crypto.randomUUID(),
      p_name: input.name,
      p_lines: [...input.lines],
    }),
  );
  const packageId = data && typeof data === 'object' && 'packageId' in data ? data.packageId : null;
  if (error || typeof packageId !== 'string') {
    throw new Error(`Failed to seed a Leistungspaket: ${error?.message ?? 'no id'}`);
  }
  return packageId;
}
