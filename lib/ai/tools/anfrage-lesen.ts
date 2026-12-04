import 'server-only';

import { recordText } from '@/lib/ai/context';
import { defineTool } from '@/lib/ai/tools/define-tool';
import { formatSiteAddress } from '@/lib/clients/types';
import { anyLabelReadFailed, readLabelWave, readRequestRow } from '@/lib/requests/detail-reads';
import {
  REQUEST_CATEGORY_LABELS,
  REQUEST_STATUS_LABELS,
  REQUEST_URGENCY_LABELS,
  toClientRequest,
} from '@/lib/requests/types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { z } from '@/lib/zod';

/** A description's share of one answer: the Anfrage page shows the rest. */
const DETAILS_CHARACTERS = 4_000;

/** `%`, `_` and `\` match literally in an ILIKE pattern. */
const literal = (text: string): string => text.replace(/[\\%_]/g, (char) => `\\${char}`);

/**
 * One Anfrage by its number through the reads of `/anfragen/[requestId]`:
 * what was asked, for which customer, site and Anlage, never the caller's
 * phone or email (B19). Its texts are record text (B8). `defineTool` refuses
 * every role but Admin and Büro first, as the page does.
 */
export const anfrageLesen = defineTool({
  name: 'anfrage_lesen',
  label: 'Anfrage lesen',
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
    // Numbers are unique in the organization; one typed in another case still finds its Anfrage.
    const { data: found, error } = await admin
      .from('client_requests')
      .select('id')
      .eq('organization_id', ctx.orgId)
      .ilike('request_number', literal(input.nummer))
      .limit(2);
    if (error) return { status: 'failed' };
    const [match, other] = found;
    if (!match || other) return { status: 'ok', value: { anfrage: null } };
    const row = await readRequestRow(admin, ctx.orgId, match.id);
    if (row.error) return { status: 'failed' };
    if (!row.data) return { status: 'ok', value: { anfrage: null } };
    const request = toClientRequest(row.data);
    const labels = await readLabelWave(admin, ctx.orgId, request, []);
    if (anyLabelReadFailed(labels, {})) return { status: 'failed' };
    const [client, site, , , equipment] = labels;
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
    };
  },
});
