import 'server-only';

import { anfrageLesen } from '@/lib/ai/tools/anfrage-lesen';
import { auftraegeFinden } from '@/lib/ai/tools/auftraege-finden';
import { jobListQuery } from '@/lib/jobs/list-page';
import { countJobListEntries, readJobListPage } from '@/lib/jobs/list-server';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { KiStarter } from '@/lib/ui/ki-starters';

// The questions WerkFlow KI's start offers from the person's own work
// (werk-flow/werkflow-planning#862): each with the figure it is about, read as
// the tool that answers it reads, for the caller's organization and role. A
// role whose tools cannot answer a question is never offered it, and a
// question about nothing (no Anfrage, no Auftrag without a date) leaves its
// card out.

/** The open Anfrage statuses, as the Anfrage page edits them. */
const OPEN_REQUESTS = ['offen', 'in_klaerung'] as const;

type Card = Promise<KiStarter | null | 'load_failed'>;

async function undatedCard(context: ActionContext): Card {
  const count = await countJobListEntries(context, 'active', jobListQuery({ undated: true }));
  if (count === 'load_failed') return count;
  return count > 0 ? { kind: 'ohne_termin', count } : null;
}

async function parkedCard(context: ActionContext): Card {
  const count = await countJobListEntries(context, 'parked', jobListQuery());
  if (count === 'load_failed') return count;
  return count > 0 ? { kind: 'geparkt', count } : null;
}

/** The customer of the open work that is due first, with how much of it is open. */
async function customerCard(context: ActionContext): Card {
  const off = jobListQuery({ enabled: false });
  const page = await readJobListPage(context, {
    active: jobListQuery({ direction: 'asc', pageSize: 10 }),
    parked: off,
    archived: off,
  });
  if (page === 'load_failed') return page;
  const clientOf = new Map(
    [...page.jobs, ...page.projects].map((entry) => [entry.id, entry.clientId] as const),
  );
  const clientId = page.pagination.pages.active.entries
    .map((entry) => clientOf.get(entry.id))
    .find((id) => typeof id === 'string');
  const customer = clientId ? page.clientMap[clientId] : undefined;
  if (!clientId || !customer) return null;
  const count = await countJobListEntries(context, 'active', jobListQuery({ clientIds: [clientId] }));
  if (count === 'load_failed') return count;
  return { kind: 'kunde', customer, count };
}

/** The open Anfrage received last, by its number and its customer. */
async function requestCard({ orgId }: ActionContext): Card {
  const admin = createSupabaseAdminClient();
  const request = await admin
    .from('client_requests')
    .select('request_number, client_id, received_at')
    .eq('organization_id', orgId)
    .in('status', [...OPEN_REQUESTS])
    .not('request_number', 'is', null)
    .order('received_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (request.error) return 'load_failed';
  if (!request.data?.request_number) return null;
  const { request_number: number, client_id: clientId, received_at: receivedAt } = request.data;
  if (!clientId) return { kind: 'anfrage', number, customer: null, receivedAt };
  const client = await admin
    .from('clients')
    .select('name')
    .eq('organization_id', orgId)
    .eq('id', clientId)
    .maybeSingle();
  if (client.error) return 'load_failed';
  return { kind: 'anfrage', number, customer: client.data?.name ?? null, receivedAt };
}

/**
 * The start's questions for the caller, in the order the start shows them. A
 * read that fails leaves its card out and is logged: the cards are a way in,
 * and the composer answers every question without them.
 */
export async function readKiStarters(context: ActionContext): Promise<KiStarter[]> {
  const findsWork = auftraegeFinden.roles.includes(context.role);
  const readsRequests = anfrageLesen.roles.includes(context.role);
  const cards = await Promise.all([
    findsWork ? undatedCard(context) : null,
    readsRequests ? requestCard(context) : null,
    findsWork ? parkedCard(context) : null,
    findsWork ? customerCard(context) : null,
  ]);
  if (cards.includes('load_failed')) logError('ki starters: a read failed');
  return cards.filter((card): card is KiStarter => card !== null && card !== 'load_failed');
}
