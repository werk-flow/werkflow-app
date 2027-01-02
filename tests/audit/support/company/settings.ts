import { createHash, randomUUID } from 'node:crypto';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { seedWholesalerConnection } from '../../../golden/support/db/wholesaler-connections';
import { seedWerkflowSubscription } from '../../../golden/support/db/werkflow-billing';
import { ownerLeave } from './people';
import { berlinInstant, COMPANY_NAME, day, workday, type CompanySeed } from './records';

/** What the owner set up: substitutes, onboarding, closing days, the on-call pay, a wholesaler login, a data export and the WerkFlow subscription. */
export async function seedSettings(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, ownerId, records } = seed;
  const owner = { p_actor_id: ownerId, p_organization_id: organizationId };
  const [from, until] = ownerLeave(seed);
  for (const [responsibility, substitute] of [
    ['leave_approval', 'konrad'],
    ['work_artifact_approval', 'kim'],
  ] as const)
    await admin
      .rpc('create_responsibility_delegation', {
        ...owner,
        p_responsibility: responsibility,
        p_delegator_employee_record_id: records.id('employee', 'karla'),
        p_substitute_employee_record_id: records.id('employee', substitute),
        p_valid_from: from,
        p_valid_until: until,
        p_note: 'Karla ist im Urlaub.',
      })
      .throwOnError();
  await admin
    .rpc(
      'publish_personnel_onboarding_template',
      rpcArgs('publish_personnel_onboarding_template', {
        ...owner,
        p_template_id: null,
        p_expected_version: 0,
        p_name: 'Neu im Kundendienst',
        p_description: 'Was vor dem ersten Einsatz und in der ersten Woche erledigt sein muss.',
        p_items: [
          ['document', 'Führerschein vorlegen', true, 0],
          ['manual', 'Arbeitskleidung und Werkzeugkoffer ausgeben', false, 1],
          ['acknowledgement', 'Unterweisung zur Arbeitssicherheit lesen', true, 0],
          ['manual', 'Einweisung in Bus 2 und das Lager', false, 5],
        ].map(([requirementType, title, blocksAccess, dueOffsetDays]) => ({
          requirementType,
          title,
          description: null,
          isRequired: true,
          blocksAccess,
          dueOffsetDays,
        })),
        p_operation_id: randomUUID(),
        p_request_hash: createHash('sha256').update('Neu im Kundendienst').digest('hex'),
      }),
    )
    .throwOnError();
  await admin
    .from('organization_closure_days')
    .insert([
      { organization_id: organizationId, closure_date: workday(seed, 40), label: 'Betriebsversammlung' },
      { organization_id: organizationId, closure_date: workday(seed, 120), label: 'Betriebsausflug' },
    ])
    .throwOnError();
  await admin
    .rpc('save_standby_allowance_rule', {
      ...owner,
      p_amount_cents: 15_000,
      p_unit: 'week',
      p_effective_from: day(seed, 0),
      p_expected_rule_count: 0,
    })
    .throwOnError();
  await seedWholesalerConnection({ organizationId, adminId: ownerId });
  await seedExport(seed);
  await seedWerkflowSubscription(
    { orgId: organizationId, orgName: COMPANY_NAME, users: { admin: { id: ownerId } } },
    { cancelAtPeriodEnd: false },
  );
}

/** Last week's data export: its data is built, the documents are not. No listed screen downloads the archive. */
async function seedExport({ admin, organizationId, ownerId, ...seed }: CompanySeed): Promise<void> {
  const requestedAt = berlinInstant(day(seed, -2), '16:05');
  const { data: saved } = await admin
    .from('organization_exports')
    .insert({
      organization_id: organizationId,
      requested_by: ownerId,
      requested_at: requestedAt,
      part_count: 2,
      file_count: 14,
      file_bytes: 46_200_000,
    })
    .select('id')
    .single()
    .throwOnError();
  const part = { organization_id: organizationId, export_id: saved.id };
  const path = (number: number) => `${organizationId}/datenexporte/${saved.id}/teil-${number}.zip`;
  await admin
    .from('organization_export_parts')
    .insert([
      {
        ...part,
        part_number: 1,
        kind: 'data',
        state: 'ready',
        archive_path: path(1),
        archive_bytes: 1_840_000,
        file_count: 0,
        file_bytes: 0,
        build_started_at: requestedAt,
        built_at: berlinInstant(day(seed, -2), '16:07'),
        expires_at: berlinInstant(day(seed, 5), '16:07'),
      },
      {
        ...part,
        part_number: 2,
        kind: 'files',
        state: 'pending',
        archive_path: path(2),
        file_count: 14,
        file_bytes: 46_200_000,
      },
    ])
    .throwOnError();
}
