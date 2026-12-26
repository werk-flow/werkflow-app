import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { uuidSchema } from '../../../../lib/validation/uuid';
import { requireEnv } from '../env';

// Only the local browser world. Approval still lives in app_private, outside the REST API.
// Both documents start approved, for the same amount, with no other invoices from this supplier.
export function seedOpenPair(orgId: string, actorId: string): string {
  const host = new URL(requireEnv('NEXT_PUBLIC_SUPABASE_URL')).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost')
    throw new Error('Open item fixtures require the local stack.');
  const suffix = randomUUID().slice(0, 8);
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'supabase_db_werkflow-app',
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    {
      stdio: ['pipe', 'ignore', 'pipe'],
      input: `do $$
 declare
 org constant uuid:='${uuidSchema.parse(orgId)}';
 actor constant uuid:='${uuidSchema.parse(actorId)}';
 supplier constant uuid:=gen_random_uuid();
 doc uuid;
 bill uuid;
 kind text;
 number text;
 begin
 insert into public.inventory_suppliers(id, organization_id, name) values(supplier,org,'Rohrhandel ${suffix}');
 foreach kind in array array['invoice','credit_note'] loop
 doc:=gen_random_uuid();
 number:=case when kind='invoice' then 'RE-' else 'GS-' end || '${suffix}';
 insert into public.documents(id,organization_id,storage_path,original_file_name,display_name,size_bytes,uploaded_by)
 values(doc,org,org || '/' || doc,'beleg.pdf',number,10,actor);
 bill:=public.register_supplier_invoice(actor,org,gen_random_uuid(),doc,org || '/' || doc,
 encode(sha256(doc::text::bytea),'hex'),'typed',jsonb_build_object('kind',kind,'supplier_id',supplier,
 'invoice_number',number,'net_cents',18000,'tax_cents',3420,'gross_cents',21420,
 'taxes','[{"tax_category":"S","tax_rate_basis_points":1900,"net_cents":18000,"tax_cents":3420}]'::jsonb));
 perform app_private.decide_supplier_invoice(actor,org,bill,1,gen_random_uuid(),'approve');
 end loop;
 end $$;`,
    },
  );
  return suffix;
}
