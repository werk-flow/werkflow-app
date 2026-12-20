import { z } from 'zod';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { offerContentArgument } from '../../../../lib/offers/amounts';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { testAiOrganizationId } from '../../../../lib/testing/ai-test-organization';
import {
  createOrganizationWithSettings,
  createTestUser,
  goldenTestEmail,
  goldenTestOrganizationName,
} from '../seed';
import type { TestUser, TestWorld } from '../world';
import { createAdminClient } from './shared';

export type KiRole = 'admin' | 'buero' | 'employee';
export type KiOrganization = { organizationId: string; users: Record<KiRole, TestUser> };

/** A UUID that follows from its seed, so a later test of the run finds the same record. */
function seededUuid(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function kiUser(world: TestWorld, role: KiRole, firstName: string): TestUser {
  return {
    id: seededUuid(`${world.runId}:ki:${role}`),
    email: goldenTestEmail(`ki-${role}`, world.runId),
    password: `GgKi!${world.runId}#2026`,
    firstName,
    lastName: 'Kirsch',
  };
}

/** Creates the people a set-up attempt of this run has not created yet. */
async function createMissingUsers(
  admin: ReturnType<typeof createAdminClient>,
  users: TestUser[],
): Promise<void> {
  const { data: existing } = await admin
    .from('profiles')
    .select('id')
    .in(
      'id',
      users.map((user) => user.id),
    )
    .throwOnError();
  const created = new Set(existing.map((profile) => profile.id));
  for (const user of users) if (!created.has(user.id)) await createTestUser(admin, user);
}

/**
 * Whether the organization is this run's and its set-up finished: switching WerkFlow KI on is its last
 * write. Its owner tells the run, because the company of a design review renames it.
 */
async function setUpForRun(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  ownerId: string,
  existing: { admin_id: string } | null,
): Promise<boolean> {
  if (existing?.admin_id !== ownerId) return false;
  const { data: settings } = await admin
    .from('ai_organization_settings')
    .select('enabled')
    .eq('organization_id', organizationId)
    .maybeSingle()
    .throwOnError();
  return settings?.enabled === true;
}

/**
 * This checkout's KI organization, the one the local test server releases
 * (lib/testing/ai-test-organization.ts), with WerkFlow KI switched on and its
 * own three people, so the world's roles keep one organization. Seeded once
 * per run; an attempt that stopped part-way is set up again, with the people
 * it already created. The world owns the people's addresses and the
 * organization's name, so its teardown removes both.
 */
export async function kiOrganizationFor(world: TestWorld): Promise<KiOrganization> {
  const admin = createAdminClient();
  const organizationId = testAiOrganizationId(resolve(__dirname, '../../../..'));
  const name = goldenTestOrganizationName('KI', world.runId);
  const users = {
    admin: kiUser(world, 'admin', 'Karla'),
    buero: kiUser(world, 'buero', 'Konrad'),
    employee: kiUser(world, 'employee', 'Kim'),
  };
  const { data: existing } = await admin
    .from('organizations')
    .select('admin_id')
    .eq('id', organizationId)
    .maybeSingle()
    .throwOnError();
  if (await setUpForRun(admin, organizationId, users.admin.id, existing)) return { organizationId, users };
  // A crashed run's organization, or this run's half set-up one, would still hold the id.
  if (existing) await admin.from('organizations').delete().eq('id', organizationId).throwOnError();
  await createMissingUsers(admin, Object.values(users));
  await admin.from('subscriptions').delete().eq('user_id', users.admin.id).throwOnError();
  await admin
    .from('subscriptions')
    .insert({ user_id: users.admin.id, status: 'active', plan_id: 'golden-test' })
    .throwOnError();
  await createOrganizationWithSettings(admin, organizationId, name, users.admin.id);
  await admin
    .from('organization_members')
    .insert([
      { organization_id: organizationId, user_id: users.buero.id, role: 'buero' },
      { organization_id: organizationId, user_id: users.employee.id, role: 'employee' },
    ])
    .throwOnError();
  await admin
    .rpc('set_ai_organization_enabled', {
      p_organization_id: organizationId,
      p_actor_id: users.admin.id,
      p_enabled: true,
    })
    .throwOnError();
  return { organizationId, users };
}

/** The KI organization's job of the panel journey, assigned to its employee; a repeat finds it. */
export async function kiJobFor(ki: KiOrganization): Promise<{ id: string; number: string }> {
  const admin = createAdminClient();
  const number = 'KI-1';
  const { data: existing } = await admin
    .from('jobs')
    .select('id')
    .eq('organization_id', ki.organizationId)
    .eq('job_number', number)
    .maybeSingle()
    .throwOnError();
  if (existing) return { id: existing.id, number };
  const { data: job } = await admin
    .from('jobs')
    .insert({
      organization_id: ki.organizationId,
      created_by: ki.users.admin.id,
      job_number: number,
      title: 'Gastherme warten',
      description: 'Jährliche Wartung, Abgasmessung und Sichtprüfung.',
    })
    .select('id')
    .single()
    .throwOnError();
  await admin
    .from('job_assignments')
    .insert({
      job_id: job.id,
      organization_id: ki.organizationId,
      assigned_by: ki.users.admin.id,
      user_id: ki.users.employee.id,
    })
    .throwOnError();
  return { id: job.id, number };
}

/** Where a seeded WerkFlow KI change stands on its card. */
type KiApprovalSeed = 'pending' | 'executed' | 'denied' | 'expired';

const SEEDED_ANFRAGE = {
  kurzbeschreibung: 'Heizung im Keller fällt aus',
  anrufer: 'Frau Berger',
  telefon: '0711 4455667',
  dringlichkeit: 'hoch',
};

/**
 * The Büro member's turn in which WerkFlow KI proposed an Anfrage
 * (werk-flow/werkflow-planning#536), written through the database calls of a
 * live turn and left `state`: still waiting, captured through the approval,
 * denied, or shown past its expiry. A repeat finds the turn started and
 * writes nothing. Returns the thread and, once captured, the Anfrage.
 */
async function seedKiApproval(
  ki: KiOrganization,
  state: KiApprovalSeed,
): Promise<{ threadId: string; requestId: string | null }> {
  const admin = createAdminClient();
  const author = { p_organization_id: ki.organizationId, p_user_id: ki.users.buero.id };
  const threadId = seededUuid(`${ki.users.buero.id}:approval:${state}`);
  const command = seededUuid(`${threadId}:command`);
  const key = `${command}:tool:1`;
  const { data } = await admin
    .rpc('start_ai_turn', {
      ...author,
      p_thread_id: threadId,
      p_title: 'Frau Berger hat angerufen',
      p_command_id: command,
      p_text: 'Frau Berger hat angerufen, ihre Heizung im Keller fällt aus. Leg bitte eine Anfrage an.',
      p_reserve_micro_usd: 1000,
    })
    .single()
    .throwOnError();
  if (data.verdict === 'started' && data.run_id && data.answer_item_id) {
    const card = {
      title: `Neue Anfrage: ${SEEDED_ANFRAGE.kurzbeschreibung}`,
      fields: [
        { label: 'Kurzbeschreibung', value: SEEDED_ANFRAGE.kurzbeschreibung },
        { label: 'Anrufer', value: SEEDED_ANFRAGE.anrufer },
        { label: 'Telefon', value: SEEDED_ANFRAGE.telefon, check: 'phone' },
        { label: 'Kategorie', value: 'Sonstiges' },
        { label: 'Dringlichkeit', value: 'Hoch' },
      ],
    };
    const ledger = {
      p_ledger_key: key,
      p_model_id: 'seed',
      p_prompt_version: 'seed',
      p_outcome: 'tool_call_anfrage_anlegen_ok',
    };
    const body = { revision: 2, label: 'Anfrage anlegen', control: 'confirm', outcome: 'ok' };
    const run = { ...author, p_run_id: data.run_id };
    await admin
      .rpc('record_ai_approval', {
        ...run,
        p_item_key: key,
        p_tool_call_id: `toolu_${state}`,
        p_tool_name: 'anfrage_anlegen',
        p_arguments: SEEDED_ANFRAGE,
        p_body: { ...body, approval: card },
        ...ledger,
      })
      .throwOnError();
    await admin
      .rpc('update_ai_thread_item', {
        ...author,
        p_item_id: data.answer_item_id,
        p_status: 'complete',
        p_body: { text: 'Ich habe die Anfrage vorbereitet. Prüf die Werte und bestätige sie.' },
      })
      .throwOnError();
    await admin
      .rpc('settle_ai_run', {
        p_organization_id: ki.organizationId,
        p_run_id: data.run_id,
        p_status: 'succeeded',
      })
      .throwOnError();
    const { data: approval } = await admin
      .from('ai_approvals')
      .select('id')
      .eq('organization_id', ki.organizationId)
      .eq('thread_id', threadId)
      .single()
      .throwOnError();
    // The person's decision, as the card sends it once the turn settled.
    if (state === 'executed' || state === 'denied')
      await admin
        .rpc('decide_ai_card', {
          ...author,
          p_thread_id: threadId,
          p_decision: state === 'executed' ? 'approve' : 'deny',
          p_arguments: { [approval.id]: SEEDED_ANFRAGE },
        })
        .throwOnError();
    // The card reads its expiry from the row: a day back, it shows as a day later.
    if (state === 'expired')
      await admin
        .rpc('record_ai_tool_item', {
          ...run,
          p_kind: 'tool_call',
          p_status: 'complete',
          p_item_key: key,
          p_body: {
            ...body,
            revision: 3,
            approval: { ...card, id: approval.id, state: 'pending', expiresAt: '2026-01-01T00:00:00+00:00' },
          },
        })
        .throwOnError();
  }
  // The capture's key is the approval's id.
  const { data: approval } = await admin
    .from('ai_approvals')
    .select('id')
    .eq('organization_id', ki.organizationId)
    .eq('thread_id', threadId)
    .single()
    .throwOnError();
  const { data: request } = await admin
    .from('client_requests')
    .select('id')
    .eq('organization_id', ki.organizationId)
    .eq('attempt_key', approval.id)
    .maybeSingle()
    .throwOnError();
  return { threadId, requestId: request?.id ?? null };
}

/** The Büro member's thread with a proposed Anfrage left `state`, as a capture's destination. */
export async function kiThreadWithApproval(
  world: TestWorld,
  state: KiApprovalSeed,
): Promise<{ route: string }> {
  const { threadId } = await seedKiApproval(await kiOrganizationFor(world), state);
  return { route: `/ki?chat=${threadId}` };
}

/** The Anfrage WerkFlow KI captured once the Büro member approved it, as a capture's destination. */
export async function kiCapturedAnfrage(world: TestWorld): Promise<{ route: string }> {
  const { requestId } = await seedKiApproval(await kiOrganizationFor(world), 'executed');
  if (!requestId) throw new Error('The approved KI change captured no Anfrage.');
  return { route: `/anfragen/${requestId}` };
}

const SKONTO = 'Ich schreibe Angebote immer mit 2 % Skonto.';
const NOTE_VERSIONS = [
  SKONTO,
  `${SKONTO}\nIch arbeite meist in Stuttgart-Vaihingen.`,
  `${SKONTO}\nKurze Antworten, bitte.`,
];

/**
 * The person's note on „Was WerkFlow KI sich merkt“ (werk-flow/werkflow-planning#538):
 * none for the employee, three saved versions for Büro, and for the admin the
 * same three taken back to the first. A repeat writes only what an earlier run left out.
 */
export async function kiMemoryPage(world: TestWorld, role: KiRole): Promise<{ route: string }> {
  const ki = await kiOrganizationFor(world);
  const admin = createAdminClient();
  const member = { p_organization_id: ki.organizationId, p_user_id: ki.users[role].id };
  const { data } = await admin
    .from('ai_memories')
    .select('version')
    .eq('organization_id', ki.organizationId)
    .eq('user_id', ki.users[role].id)
    .maybeSingle()
    .throwOnError();
  const writes = role === 'employee' ? [] : [...NOTE_VERSIONS, ...(role === 'admin' ? [1] : [])];
  // Each write is the note's next version, so a seed cut short goes on from the version it reached.
  const done = data?.version ?? 0;
  for (const [index, write] of writes.slice(done).entries())
    await admin
      .rpc(
        'save_person_memory',
        rpcArgs('save_person_memory', {
          ...member,
          p_expected_version: done + index,
          p_content: typeof write === 'string' ? write : null,
          p_restore_version: typeof write === 'number' ? write : null,
        }),
      )
      .throwOnError();
  return { route: '/ki/gedaechtnis' };
}

/**
 * The Büro member's turn in which WerkFlow KI proposed to change their note, still
 * waiting for them: the card shows the removed and the added line. A repeat finds it.
 */
export async function kiThreadWithMemoryCard(world: TestWorld): Promise<{ route: string }> {
  const ki = await kiOrganizationFor(world);
  await kiMemoryPage(world, 'buero');
  const admin = createAdminClient();
  const author = { p_organization_id: ki.organizationId, p_user_id: ki.users.buero.id };
  const threadId = seededUuid(`${ki.users.buero.id}:memory-card`);
  const command = seededUuid(`${threadId}:command`);
  const { data } = await admin
    .rpc('start_ai_turn', {
      ...author,
      p_thread_id: threadId,
      p_title: 'Skonto',
      p_command_id: command,
      p_text: 'Merk dir: Angebote ab jetzt mit 3 % Skonto.',
      p_reserve_micro_usd: 1000,
    })
    .single()
    .throwOnError();
  if (data.verdict === 'started' && data.run_id && data.answer_item_id) {
    const change = { aktion: 'ersetzen', alt: SKONTO, neu: 'Ich schreibe Angebote immer mit 3 % Skonto.' };
    await admin
      .rpc('record_ai_approval', {
        ...author,
        p_run_id: data.run_id,
        p_item_key: `${command}:tool:1`,
        p_tool_call_id: 'toolu_memory',
        p_tool_name: 'merken',
        p_arguments: change,
        p_body: {
          revision: 2,
          label: 'Merken',
          control: 'confirm',
          outcome: 'ok',
          approval: {
            title: 'Was WerkFlow KI sich merkt',
            kind: 'memory',
            fields: [
              { label: 'Entfällt', value: change.alt, change: 'removed' },
              { label: 'Neu', value: change.neu, change: 'added' },
            ],
          },
        },
        p_ledger_key: `${command}:tool:1`,
        p_model_id: 'seed',
        p_prompt_version: 'seed',
        p_outcome: 'tool_call_merken_ok',
      })
      .throwOnError();
    await admin
      .rpc('update_ai_thread_item', {
        ...author,
        p_item_id: data.answer_item_id,
        p_status: 'complete',
        p_body: { text: 'Ich ändere deine Notiz, sobald du bestätigst.' },
      })
      .throwOnError();
    await admin
      .rpc('settle_ai_run', {
        p_organization_id: ki.organizationId,
        p_run_id: data.run_id,
        p_status: 'succeeded',
      })
      .throwOnError();
  }
  return { route: `/ki?chat=${threadId}` };
}

/** The offer's one priced Position before a draft: two radiators at 450 € each, which a draft keeps as 1.1. */
const KI_OFFER_POSITION = {
  kind: 'free',
  name: 'Heizkörper tauschen',
  description: 'Zwei Plattenheizkörper Typ 22 im Wohnzimmer',
  positionType: { kind: 'normal' },
  quantity: '2',
  unit: 'piece',
  unitPriceCents: 45_000,
  priceQuantity: 1,
  taxRateBasisPoints: 1900,
  source: null,
  cost: null,
  priceSource: { kind: 'manuell' },
  packageSource: null,
} as const;

/**
 * An offer in „Entwurf“ of the KI organization's customer with one priced
 * Position, made once per `purpose` and run through the offer write
 * functions, so each journey or capture drafts into its own offer.
 */
export async function kiOfferFor(
  ki: KiOrganization,
  purpose: string,
): Promise<{ id: string; route: string }> {
  const admin = createAdminClient();
  const clientId = seededUuid(`${ki.organizationId}:ki-offer-client`);
  await admin
    .from('clients')
    .upsert(
      { id: clientId, organization_id: ki.organizationId, name: 'Familie Berger', client_type: 'privat' },
      { onConflict: 'id', ignoreDuplicates: true },
    )
    .throwOnError();
  const { data: offerId } = await admin
    .rpc(
      'create_offer',
      rpcArgs('create_offer', {
        p_actor_id: ki.users.buero.id,
        p_organization_id: ki.organizationId,
        p_attempt_key: seededUuid(`${ki.organizationId}:ki-offer:${purpose}`),
        p_title: 'Heizkörper im Wohnzimmer tauschen',
        p_client_id: clientId,
        p_site_id: null,
        p_contact_id: null,
        p_work_kind: null,
        p_work_id: null,
      }),
    )
    .throwOnError();
  if (!offerId) throw new Error('The KI offer was not created.');
  const content = offerContentArgument([{ title: 'Heizung', positions: [KI_OFFER_POSITION] }]);
  if (!content) throw new Error('The KI offer content does not compute.');
  // As writeOfferContent sends it: the cost goes as purchaseCost.
  const sections = content.sections.map((section) => ({
    ...section,
    positions: section.positions.map((position) => {
      if (position.kind !== 'free') return position;
      const { cost, ...values } = position;
      return { ...values, purchaseCost: cost };
    }),
  }));
  await admin
    .rpc('save_offer_content', {
      p_actor_id: ki.users.buero.id,
      p_organization_id: ki.organizationId,
      p_offer_id: offerId,
      p_expected_content_version: 1,
      p_attempt_key: seededUuid(`${ki.organizationId}:ki-offer-content:${purpose}`),
      p_sections: sections,
      p_totals: { ...content.totals, positionTypes: true, adjustments: true, packages: true },
    })
    .throwOnError();
  return { id: offerId, route: `/angebote/${offerId}` };
}

/** An offer's saved content as the database holds it: its content version and each line in order. */
export type KiOfferSnapshot = {
  contentVersion: number;
  lines: Array<{ name: string; quantity: string | null; unitPriceCents: number | null }>;
};

const offerSnapshotSchema = z.object({
  contentVersion: z.number().int(),
  sections: z.array(
    z.object({
      positions: z.array(
        z.object({
          name: z.string(),
          quantity: z.string().optional(),
          unitPriceCents: z.number().int().optional(),
        }),
      ),
    }),
  ),
});

/** The offer's saved content through `get_offer`, the reader of its page, for the KI organization. */
export async function kiOfferSnapshot(ki: KiOrganization, offerId: string): Promise<KiOfferSnapshot> {
  const { data } = await createAdminClient()
    .rpc('get_offer', { p_organization_id: ki.organizationId, p_offer_id: offerId })
    .throwOnError();
  const offer = offerSnapshotSchema.parse(data);
  return {
    contentVersion: offer.contentVersion,
    lines: offer.sections.flatMap((section) =>
      section.positions.map((line) => ({
        name: line.name,
        quantity: line.quantity ?? null,
        unitPriceCents: line.unitPriceCents ?? null,
      })),
    ),
  };
}

const RULE_VERSIONS = ['Erst das Rohrnetz spülen, dann befüllen.', 'Vor Ort immer Schuhüberzieher tragen.'];
const RULE_PROPOSALS = [
  { aktion: 'hinzufuegen', neu: 'Bei Gasthermen immer zuerst die Abgasmessung machen.' },
  {
    aktion: 'ersetzen',
    alt: RULE_VERSIONS[0],
    neu: 'Erst das Rohrnetz spülen, dann befüllen und entlüften.',
  },
];

/**
 * „Was WerkFlow KI über den Betrieb weiß“ (werk-flow/werkflow-planning#539): two
 * changes of the rules WerkFlow KI proposed in a Büro member's turns, waiting
 * for review, and the rules written twice and taken back to the first. A repeat
 * proposes nothing new and writes only what an earlier run left out.
 */
export async function kiOrganizationMemoryPage(world: TestWorld): Promise<{ route: string }> {
  const ki = await kiOrganizationFor(world);
  const admin = createAdminClient();
  const writer = {
    p_organization_id: ki.organizationId,
    p_user_id: ki.users.admin.id,
    p_document: 'regeln',
  } as const;
  const { data } = await admin
    .from('ai_memories')
    .select('version')
    .eq('organization_id', ki.organizationId)
    .eq('document', 'regeln')
    .maybeSingle()
    .throwOnError();
  const writes = [...RULE_VERSIONS, 1];
  const done = data?.version ?? 0;
  for (const [index, write] of writes.slice(done).entries())
    await admin
      .rpc(
        'save_organization_memory',
        rpcArgs('save_organization_memory', {
          ...writer,
          p_expected_version: done + index,
          p_content: typeof write === 'string' ? write : null,
          p_restore_version: typeof write === 'number' ? write : null,
        }),
      )
      .throwOnError();
  for (const [index, change] of RULE_PROPOSALS.entries())
    await admin
      .rpc('propose_organization_memory', {
        p_organization_id: ki.organizationId,
        p_user_id: ki.users.buero.id,
        p_thread_id: seededUuid(`${ki.users.buero.id}:organization-memory`),
        p_call_key: `golden:${index}`,
        p_document: 'regeln',
        p_change: change,
      })
      .throwOnError();
  return { route: '/einstellungen/organisation/ki-wissen' };
}
