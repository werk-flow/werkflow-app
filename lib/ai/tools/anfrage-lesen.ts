import 'server-only';

import { recordText } from '@/lib/ai/context';
import { defineTool } from '@/lib/ai/tools/define-tool';
import { namedDoing, NOTHING_FOUND, recordLine } from '@/lib/ai/tools/tool-lines';
import { formatSiteAddress } from '@/lib/clients/types';
import { readRequestPlace, readRequestRow } from '@/lib/requests/detail-reads';
import {
  REQUEST_CATEGORY_LABELS,
  REQUEST_STATUS_LABELS,
  REQUEST_URGENCY_LABELS,
  toClientRequest,
  requestDetailHref,
} from '@/lib/requests/types';
import { type AdminClient, createSupabaseAdminClient } from '@/lib/supabase/admin';
import { z } from '@/lib/zod';

/** A description's share of one answer: the Anfrage page shows the rest. */
const DETAILS_CHARACTERS = 4_000;

/**
 * The Anfrage of the organization under `number`: exactly as typed, else in
 * upper case, as WerkFlow numbers them. No pattern match: a `*` or `%` in a
 * number would match other Anfragen. A hand-made number in mixed case is found
 * as typed.
 */
async function requestIdOf(
  admin: AdminClient,
  organizationId: string,
  number: string,
): Promise<string | null | 'failed'> {
  for (const candidate of new Set([number, number.toUpperCase()])) {
    const { data, error } = await admin
      .from('client_requests')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('request_number', candidate)
      .maybeSingle();
    if (error) return 'failed';
    if (data) return data.id;
  }
  return null;
}

/**
 * One Anfrage by its number through the reads of `/anfragen/[requestId]`:
 * what was asked, for which customer, site and Anlage, never the caller's
 * phone or email (B19). Its texts are record text (B8). `defineTool` refuses
 * every role but Admin and Büro first, as the page does.
 */
export const anfrageLesen = defineTool({
  name: 'anfrage_lesen',
  label: 'Anfrage lesen',
  doing: (input) => namedDoing(input.nummer, (nummer) => `Liest Anfrage ${nummer}`, 'Liest die Anfrage'),
  description: 'Liest eine Anfrage nach Nummer.',
  input: z.strictObject({
    nummer: z.string().trim().min(1).max(100).describe('Anfragenummer'),
  }),
  roles: ['admin', 'buero'],
  control: 'read',
  audit: 'ledger',
  idempotency: 'not_needed',
  dataClasses: ['work', 'customer'],
  writesMemory: false,
  async execute(input, ctx) {
    const admin = createSupabaseAdminClient();
    const requestId = await requestIdOf(admin, ctx.orgId, input.nummer);
    if (requestId === 'failed') return { status: 'failed' };
    if (!requestId) return { status: 'ok', value: { anfrage: null }, shown: NOTHING_FOUND };
    const row = await readRequestRow(admin, ctx.orgId, requestId);
    if (row.error) return { status: 'failed' };
    if (!row.data) return { status: 'ok', value: { anfrage: null }, shown: NOTHING_FOUND };
    const request = toClientRequest(row.data);
    const [client, site, equipment] = await readRequestPlace(admin, ctx.orgId, request);
    if (client.error || site.error || equipment.error) return { status: 'failed' };
    return {
      status: 'ok',
      value: {
        anfrage: {
          nummer: recordText(request.requestNumber),
          kurzbeschreibung: recordText(request.summary),
          beschreibung: recordText(request.details?.slice(0, DETAILS_CHARACTERS) ?? null),
          beschreibungGekuerzt: (request.details?.length ?? 0) > DETAILS_CHARACTERS,
          kategorie: REQUEST_CATEGORY_LABELS[request.category],
          dringlichkeit: REQUEST_URGENCY_LABELS[request.urgency],
          status: REQUEST_STATUS_LABELS[request.status],
          kunde: recordText(client.data?.name ?? null),
          einsatzort: recordText(
            site.data
              ? [
                  site.data.name,
                  formatSiteAddress({
                    street: site.data.street,
                    postalCode: site.data.postal_code,
                    city: site.data.city,
                  }),
                ]
                  .filter(Boolean)
                  .join(' · ')
              : request.callerAddress,
          ),
          anlage: recordText(
            equipment.data ? `${equipment.data.equipment_number} · ${equipment.data.name}` : null,
          ),
        },
      },
      shown: recordLine(
        'Anfrage',
        { number: request.requestNumber, title: request.summary },
        requestDetailHref(requestId),
      ),
    };
  },
});
