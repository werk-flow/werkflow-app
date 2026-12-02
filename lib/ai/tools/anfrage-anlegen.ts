import 'server-only';

import { type AiApprovalProposal, defineTool } from '@/lib/ai/tools/define-tool';
import type { ActionContext } from '@/lib/org/action-context';
import { captureApprovedRequest } from '@/lib/requests/ai-capture';
import { REQUEST_CATEGORY_LABELS, REQUEST_URGENCY_LABELS } from '@/lib/requests/types';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { Constants } from '@/lib/supabase/database.types';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// WerkFlow KI's first change (werk-flow/werkflow-planning#536): an Anfrage,
// captured through the capture dialog's own write function once the person
// approved the card (lib/requests/ai-capture.ts). Leaves out the assignee and the time of receipt: the
// office assigns, and the request arrives when it is captured.

const input = z.strictObject({
  kurzbeschreibung: z.string().trim().min(1).max(200),
  beschreibung: z.string().trim().max(2000).optional(),
  kundeId: uuidSchema.optional(),
  anrufer: z.string().trim().max(200).optional(),
  telefon: z.string().trim().max(100).optional(),
  email: z.string().trim().max(320).optional(),
  adresse: z.string().trim().max(500).optional(),
  kategorie: z.enum(Constants.public.Enums.request_category).optional(),
  dringlichkeit: z.enum(Constants.public.Enums.request_urgency).optional(),
});

/** The customer the input names, as the card shows it; null when it is not the caller's organization's. */
async function namedCustomer(
  ctx: ActionContext,
  kundeId: string | undefined,
): Promise<string | null | undefined> {
  if (!kundeId) return undefined;
  const { data, error } = await createSupabaseAdminClient()
    .from('clients')
    .select('name, customer_number')
    .eq('organization_id', ctx.orgId)
    .eq('id', kundeId)
    .maybeSingle();
  if (error) throw error;
  return data && [data.name, data.customer_number].filter(Boolean).join(' · ');
}

export const anfrageAnlegen = defineTool({
  name: 'anfrage_anlegen',
  label: 'Anfrage anlegen',
  description:
    'Schlägt eine Anfrage vor; angelegt wird sie erst, wenn die Person die Karte bestätigt. kundeId aus kunden_finden.',
  input,
  roles: ['admin', 'buero'],
  control: 'confirm',
  audit: 'domain_history',
  idempotency: 'approval_key',
  dataClasses: ['work', 'customer'],
  writesMemory: false,
  async execute(values, ctx) {
    const kunde = await namedCustomer(ctx, values.kundeId);
    if (kunde === null) return { status: 'refused', message: 'Diesen Kunden gibt es nicht.' };
    const shown: [string, string | null | undefined][] = [
      ['Kurzbeschreibung', values.kurzbeschreibung],
      ['Beschreibung', values.beschreibung],
      ['Kunde', kunde],
      ['Anrufer', values.anrufer],
      ['Telefon', values.telefon],
      ['E-Mail', values.email],
      ['Adresse', values.adresse],
      ['Kategorie', REQUEST_CATEGORY_LABELS[values.kategorie ?? 'sonstiges']],
      ['Dringlichkeit', REQUEST_URGENCY_LABELS[values.dringlichkeit ?? 'normal']],
    ];
    const card: AiApprovalProposal = {
      title: `Neue Anfrage: ${values.kurzbeschreibung}`,
      fields: shown.flatMap(([label, value]) => (value ? [{ label, value }] : [])),
    };
    return { status: 'confirm', card };
  },
  async approved(ctx, approval) {
    const captured = await captureApprovedRequest(ctx, approval);
    return captured.success ? { status: 'executed' } : { status: 'refused', code: captured.error };
  },
});
