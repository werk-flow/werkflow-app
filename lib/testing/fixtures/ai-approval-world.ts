// WerkFlow KI's approval functions (migration 20270703090000) over the
// in-memory database, as their SQL does: supabase/tests/ai_approvals.sql
// proves the SQL. The approved capture takes the approval from its author
// while the switch is on, before it expires, for arguments of its hash, writes
// the Anfrage from those arguments and runs once under the approval's key.
import { tableRows } from './action-boundary-world';
import { type AiTurnWorld, type Outcome, ok, raise } from './ai-turn-world';

type Row = Record<string, unknown>;
type Answer = (call: { name: string; args: Row }) => Promise<Outcome> | Outcome;

const record = (value: unknown): Row => (value && typeof value === 'object' ? { ...value } : {});
const rows = (world: AiTurnWorld, table: string): Row[] => tableRows(world, table);

/** Whether another change of the approval's card stands at `status`: a card is decided one way. */
function cardHas(world: AiTurnWorld, approval: Row, status: string): boolean {
  const card = String(approval.item_key).split(':tool:')[0];
  return rows(world, 'ai_approvals').some(
    (row) =>
      row.thread_id === approval.thread_id &&
      row.id !== approval.id &&
      String(row.item_key).split(':tool:')[0] === card &&
      row.status === status,
  );
}

/** Shows an approval's state on its thread row, at the row's next revision. */
function showApproval(world: AiTurnWorld, approval: Row, result?: Row): void {
  const item = rows(world, 'ai_thread_items').find(
    (row) => row.thread_id === approval.thread_id && row.idempotency_key === approval.item_key,
  );
  if (!item) return;
  const body = record(item.body);
  item.body = {
    ...body,
    revision: Number(body.revision) + 1,
    approval: { ...record(body.approval), state: approval.status, ...(result ? { result } : {}) },
  };
}

async function recordApproval(world: AiTurnWorld, args: Row, answer: Answer): Promise<Outcome> {
  const run = rows(world, 'ai_runs').find(
    (row) =>
      row.id === args.p_run_id &&
      row.organization_id === args.p_organization_id &&
      row.user_id === args.p_user_id,
  );
  if (!run) return raise('ai_run_not_found');
  const approvals = rows(world, 'ai_approvals');
  let approval = approvals.find((row) => row.thread_id === run.thread_id && row.item_key === args.p_item_key);
  if (!approval && run.status !== 'reserved') return raise('ai_run_settled');
  const fresh = !approval;
  if (!approval) {
    approval = {
      id: `3a000000-0000-4000-8000-${String(approvals.length + 1).padStart(12, '0')}`,
      organization_id: args.p_organization_id,
      thread_id: run.thread_id,
      user_id: args.p_user_id,
      item_key: args.p_item_key,
      tool_call_id: args.p_tool_call_id,
      tool_name: args.p_tool_name,
      arguments: args.p_arguments,
      arguments_hash: JSON.stringify(args.p_arguments),
      status: 'pending',
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 24 * 3_600_000).toISOString(),
    };
    approvals.push(approval);
  }
  const body = record(args.p_body);
  const card = {
    ...record(body.approval),
    id: approval.id,
    state: approval.status,
    expiresAt: approval.expires_at,
  };
  const written = await answer({
    name: 'record_ai_tool_item',
    args: {
      p_organization_id: args.p_organization_id,
      p_user_id: args.p_user_id,
      p_run_id: args.p_run_id,
      p_kind: 'tool_call',
      p_status: 'complete',
      p_item_key: args.p_item_key,
      p_body: { ...body, approval: card },
      p_ledger_key: args.p_ledger_key,
      p_model_id: args.p_model_id,
      p_prompt_version: args.p_prompt_version,
      p_outcome: args.p_outcome,
    },
  });
  if (written.error || written.data === null) {
    if (fresh) approvals.splice(approvals.indexOf(approval), 1);
    return written.error ? written : ok(null);
  }
  const item = rows(world, 'ai_thread_items').find(
    (row) => row.thread_id === run.thread_id && row.idempotency_key === args.p_item_key,
  );
  return ok({ sequence: written.data, body: item?.body });
}

/** `create_client_request_from_ai_approval`: the Anfrage written from the approved arguments themselves. */
function captureApproved(world: AiTurnWorld, args: Row): Outcome {
  const approval = rows(world, 'ai_approvals').find(
    (row) =>
      row.id === args.p_approval_id &&
      row.organization_id === args.p_organization_id &&
      row.user_id === args.p_actor_id &&
      row.tool_name === 'anfrage_anlegen',
  );
  if (!approval) return raise('ai_approval_not_found');
  const member = world.memberships.find((row) => row.orgId === args.p_organization_id);
  if (
    args.p_actor_id !== world.callerId ||
    !member ||
    (member.accessState && member.accessState !== 'active')
  )
    return raise('ai_actor_without_access');
  const requests = rows(world, 'client_requests');
  const held = requests.find(
    (row) => row.organization_id === args.p_organization_id && row.attempt_key === approval.id,
  );
  if (approval.status === 'executed')
    return held ? ok({ requestId: held.id, created: false }) : raise('ai_approval_closed');
  const switchedOn = rows(world, 'ai_organization_settings').some(
    (row) => row.organization_id === args.p_organization_id && row.enabled === true,
  );
  if (!switchedOn) return raise('ai_disabled');
  if (approval.status !== 'pending') return raise('ai_approval_closed');
  if (cardHas(world, approval, 'denied')) return raise('ai_card_denied');
  if (Date.parse(String(approval.expires_at)) <= Date.now()) return raise('ai_approval_expired');
  if (approval.arguments_hash !== JSON.stringify(args.p_arguments)) return raise('ai_approval_changed');
  if (held) return raise('ai_approval_key_taken');
  if (member.role === 'employee') return raise('not_authorized');
  const values = record(args.p_arguments);
  const now = new Date().toISOString();
  const request: Row = {
    id: `3b000000-0000-4000-8000-${String(requests.length + 1).padStart(12, '0')}`,
    organization_id: args.p_organization_id,
    summary: values.kurzbeschreibung,
    client_id: values.kundeId ?? null,
    caller_phone: values.telefon ?? null,
    attempt_key: approval.id,
    created_at: now,
  };
  requests.push(request);
  Object.assign(approval, { status: 'executed', decided_at: now });
  showApproval(world, approval, { label: 'Anfrage', href: `/anfragen/${String(request.id)}` });
  rows(world, 'client_request_events').push({
    organization_id: args.p_organization_id,
    request_id: request.id,
    event_type: 'created',
    event_payload: {
      via: {
        agent: 'werkflow_ki',
        threadId: approval.thread_id,
        toolCallId: approval.tool_call_id,
        approvalId: approval.id,
      },
    },
  });
  return ok({ requestId: request.id, created: true });
}

function closeApproval(world: AiTurnWorld, args: Row): Outcome {
  const approval = rows(world, 'ai_approvals').find(
    (row) =>
      row.id === args.p_approval_id &&
      row.organization_id === args.p_organization_id &&
      row.user_id === args.p_user_id,
  );
  if (!approval) return raise('ai_approval_not_found');
  if (approval.status !== 'pending') return ok(approval.status);
  if (args.p_status === 'denied' && cardHas(world, approval, 'executed')) return raise('ai_card_approved');
  const expired = Date.parse(String(approval.expires_at)) <= Date.now();
  if (args.p_status === 'expired' && !expired) return raise('ai_approval_not_expired');
  Object.assign(approval, {
    status: expired ? 'expired' : args.p_status,
    decided_at: new Date().toISOString(),
  });
  showApproval(world, approval);
  return ok(approval.status);
}

/** `read_ai_card`: the caller's whole card the ids name, refused while it changed or its turn runs. */
function readCard(world: AiTurnWorld, args: Row): Outcome {
  const ids = new Set(Array.isArray(args.p_approval_ids) ? args.p_approval_ids : []);
  const own = rows(world, 'ai_approvals').filter(
    (row) =>
      row.organization_id === args.p_organization_id &&
      row.user_id === args.p_user_id &&
      row.thread_id === args.p_thread_id,
  );
  const named = own.filter((row) => ids.has(row.id));
  const cards = new Set(named.map((row) => String(row.item_key).split(':tool:')[0]));
  if (named.length !== ids.size || cards.size !== 1) return ok({ verdict: 'not_found', approvals: [] });
  const [card] = cards;
  const approvals = own.filter((row) => String(row.item_key).split(':tool:')[0] === card);
  const left = approvals.some(
    (row) => row.status === 'pending' && Date.parse(String(row.expires_at)) > Date.now() && !ids.has(row.id),
  );
  const running = rows(world, 'ai_runs').some(
    (row) => row.thread_id === args.p_thread_id && row.status === 'reserved',
  );
  return ok({ verdict: left || running ? 'card_changed' : 'ok', approvals });
}

/** How decide_ai_card closes a change whose own write refused: null leaves it as it is. */
const CLOSING: Readonly<Record<string, string | null>> = {
  ai_approval_closed: null,
  ai_approval_expired: 'expired',
  ai_card_denied: 'denied',
};

/**
 * `decide_ai_card`: the whole card read as read_ai_card does, then denied, or
 * each change run on its own with the arguments the tool parsed again. A
 * switched-off organization and a denial after a change ran refuse before
 * anything changes, as the transaction rolls back.
 */
function decideCard(world: AiTurnWorld, args: Row): Outcome {
  const values = record(args.p_arguments);
  const read = readCard(world, { ...args, p_approval_ids: Object.keys(values) });
  const card = record(read.data);
  if (card.verdict !== 'ok' || !Array.isArray(card.approvals)) return read;
  const pending = card.approvals.map(record).filter((row) => row.status === 'pending');
  const live = (row: Row) => rows(world, 'ai_approvals').find((entry) => entry.id === row.id) ?? row;
  if (args.p_decision === 'deny') {
    if (pending.some((row) => cardHas(world, live(row), 'executed'))) return raise('ai_card_approved');
    for (const row of pending) closeApproval(world, { ...args, p_approval_id: row.id, p_status: 'denied' });
    return ok({ ...card, written: [] });
  }
  const switchedOn = rows(world, 'ai_organization_settings').some(
    (row) => row.organization_id === args.p_organization_id && row.enabled === true,
  );
  if (!switchedOn) return raise('ai_disabled');
  const written: unknown[] = [];
  for (const row of pending) {
    const id = String(row.id);
    const ran = captureApproved(world, {
      p_organization_id: args.p_organization_id,
      p_actor_id: args.p_user_id,
      p_approval_id: id,
      p_arguments: values[id],
    });
    const message = ran.error?.message;
    if (message === 'ai_actor_without_access' || message === 'not_authorized') return ran;
    if (!message && record(ran.data).created === true) written.push(row.tool_name);
    const closing =
      message === undefined ? null : Object.hasOwn(CLOSING, message) ? CLOSING[message] : 'failed';
    if (closing) closeApproval(world, { ...args, p_approval_id: id, p_status: closing });
  }
  return ok({ ...card, written });
}

/**
 * `start_ai_turn_declining_cards`: the turn starts as start_ai_turn_with_files does; once it started, the
 * person's waiting changes in its thread are denied in the same call, except a card that ran a change,
 * and it answers their thread rows as they read after the decline.
 */
async function startDeclining(world: AiTurnWorld, args: Row, answer: Answer): Promise<Outcome> {
  const started = await answer({ name: 'start_ai_turn_declining_cards', args });
  const [turn] = Array.isArray(started.data) ? started.data.map(record) : [];
  if (turn?.verdict !== 'started') return started;
  const keys = new Set<unknown>();
  for (const approval of rows(world, 'ai_approvals')) {
    if (
      approval.organization_id !== args.p_organization_id ||
      approval.thread_id !== args.p_thread_id ||
      approval.user_id !== args.p_user_id ||
      approval.status !== 'pending' ||
      cardHas(world, approval, 'executed')
    )
      continue;
    closeApproval(world, { ...args, p_approval_id: approval.id, p_status: 'denied' });
    keys.add(approval.item_key);
  }
  const declined = rows(world, 'ai_thread_items')
    .filter((item) => item.thread_id === args.p_thread_id && keys.has(item.idempotency_key))
    .map(({ idempotency_key, sequence, kind, status, body }) => ({
      idempotency_key,
      sequence,
      kind,
      status,
      body,
    }));
  return ok([{ ...turn, declined }]);
}

/** Answers the approval functions, and passes every other call on. */
export function installApprovalFunctions(world: AiTurnWorld): void {
  const answer: Answer = world.rpc;
  world.rpc = (call) => {
    if (call.name === 'record_ai_approval') return recordApproval(world, call.args, answer);
    if (call.name === 'read_ai_card') return readCard(world, call.args);
    if (call.name === 'decide_ai_card') return decideCard(world, call.args);
    if (call.name === 'start_ai_turn_declining_cards') return startDeclining(world, call.args, answer);
    return answer(call);
  };
  for (const table of ['client_requests', 'client_request_events']) world.tables[table] = [];
}
