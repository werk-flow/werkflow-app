import 'server-only';

import { anfrageLesen } from '@/lib/ai/tools/anfrage-lesen';
import { auftraegeFinden } from '@/lib/ai/tools/auftraege-finden';
import { jobListQuery } from '@/lib/jobs/list-page';
import { countJobListEntries, readJobListPage } from '@/lib/jobs/list-server';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { GENERATED_NUMBER, type KiStarter, type KiStarterRead } from '@/lib/ui/ki-starters';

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
    // Only work with a customer of its own, so a page of one finds it however much comes before.
    active: jobListQuery({ direction: 'asc', pageSize: 1, withClient: true }),
    parked: off,
    archived: off,
  });
  if (page === 'load_failed') return page;
  const [first] = page.pagination.pages.active.entries;
  const job = page.jobs.find((entry) => entry.id === first?.id);
  const project = page.projects.find((entry) => entry.id === first?.id);
  const clientId = job?.clientId ?? project?.clientId;
  const number = job?.jobNumber ?? project?.projectNumber;
  const customer = clientId ? page.clientMap[clientId] : undefined;
  // The message names the customer by this number; a number WerkFlow did not generate stays out.
  if (!clientId || !customer || !number || !GENERATED_NUMBER.test(number)) return null;
  // A separate read: work parked meanwhile can leave nothing open, and a question about nothing has no card.
  const count = await countJobListEntries(context, 'active', jobListQuery({ clientIds: [clientId] }));
  if (count === 'load_failed') return count;
  return count > 0 ? { kind: 'kunde', customer, count, number } : null;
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
  // The message asks for the Anfrage by this number; a number WerkFlow did not generate stays out.
  if (!request.data?.request_number || !GENERATED_NUMBER.test(request.data.request_number)) return null;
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
 * read that fails or throws leaves its card out, is logged, and marks the read
 * failed, so the start says so and offers a retry.
 */
export async function readKiStarters(context: ActionContext): Promise<KiStarterRead> {
  const findsWork = auftraegeFinden.roles.includes(context.role);
  const readsRequests = anfrageLesen.roles.includes(context.role);
  // A read that throws, such as on a payload its reader refuses, fails its own card, never the KI page.
  const settle = (card: Card): Card => card.catch(() => 'load_failed' as const);
  const cards = await Promise.all([
    findsWork ? settle(undatedCard(context)) : null,
    readsRequests ? settle(requestCard(context)) : null,
    findsWork ? settle(parkedCard(context)) : null,
    findsWork ? settle(customerCard(context)) : null,
  ]);
  const failed = cards.includes('load_failed');
  if (failed) logError('ki starters: a read failed');
  return {
    starters: cards.filter((card): card is KiStarter => card !== null && card !== 'load_failed'),
    failed,
  };
}
