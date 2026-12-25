import { randomUUID } from 'node:crypto';
import { rpcArgs } from '../../../lib/supabase/rpc-args';
import { createAdminClient } from '../../golden/support/db/shared';
import { getJobCountByNumber } from '../../golden/support/db/work';
import type { TestWorld } from '../../golden/support/world';

// Constant texts of median length, like the made-up company's; each world is its own organization.
const CUSTOMER = 'Jakob Brandstetter';
export const AUDIT_HANDOVER = {
  project: { number: 'PRJ-2026-0911', name: 'Ölheizung durch eine Wärmepumpe ersetzen' },
  job: { number: 'AUF-2026-0911', title: 'Ölheizung warten, Düse und Filter wechseln' },
  nestedJob: { number: 'AUF-2026-0912', title: 'Alten Heizkessel und Öltank demontieren' },
} as const;
const REPORT = {
  title: 'Wartung Ölheizung',
  performedWork: 'Düse und Filter gewechselt, Abgaswerte nach der Reinigung im Sollbereich.',
};
const HOUR_MS = 3_600_000;

/**
 * Finished work with an approved report, recorded once per world: the state in which the office reviews
 * a handover. The other layout work never starts, and its review holds a notice instead of the page.
 */
export async function ensureAuditHandover(world: TestWorld): Promise<void> {
  if ((await getJobCountByNumber(world.orgId, AUDIT_HANDOVER.job.number)) === 0)
    await recordAuditHandover(world);
}

async function recordAuditHandover(world: TestWorld): Promise<void> {
  const admin = createAdminClient();
  const { project, job, nestedJob } = AUDIT_HANDOVER;
  const owned = { organization_id: world.orgId, created_by: world.users.admin.id };
  const place = { client_id: randomUUID(), site_id: randomUUID(), contact_id: randomUUID() };
  const [projectId, jobId, nestedJobId] = [randomUUID(), randomUUID(), randomUUID()];
  await admin
    .from('clients')
    .insert({ id: place.client_id, organization_id: world.orgId, name: CUSTOMER })
    .throwOnError();
  await admin
    .from('client_contacts')
    .insert({
      id: place.contact_id,
      ...owned,
      client_id: place.client_id,
      name: 'Hannelore Brandstetter',
      phone: '0221 4710507',
    })
    .throwOnError();
  await admin
    .from('client_sites')
    .insert({
      id: place.site_id,
      ...owned,
      client_id: place.client_id,
      name: 'Altbau mit Werkstatt',
      street: 'Alte Gasse 7',
      postal_code: '51143',
      city: 'Köln',
      is_primary: true,
    })
    .throwOnError();
  await admin
    .from('projects')
    .insert({ id: projectId, ...owned, ...place, name: project.name, project_number: project.number })
    .throwOnError();
  await admin
    .from('jobs')
    .insert(
      [
        { id: nestedJobId, project_id: projectId, ...nestedJob },
        { id: jobId, project_id: null, ...job },
      ].map(({ number, ...row }) => ({ ...row, ...owned, ...place, job_number: number })),
    )
    .throwOnError();
  // The field worker writes the reports: nobody approves their own.
  await admin
    .from('job_assignments')
    .insert(
      [nestedJobId, jobId].map((id) => ({
        job_id: id,
        organization_id: world.orgId,
        assigned_by: world.users.admin.id,
        user_id: world.users.employee.id,
      })),
    )
    .throwOnError();
  for (const id of [nestedJobId, jobId]) await finishJob(world, id);
  for (const target of [{ jobId }, { jobId: nestedJobId }, { projectId }]) await approveReport(world, target);
}

async function finishJob(world: TestWorld, jobId: string): Promise<void> {
  for (const [version, state] of (['in_progress', 'execution_complete'] as const).entries())
    await createAdminClient()
      .rpc(
        'transition_work_execution',
        rpcArgs('transition_work_execution', {
          p_organization_id: world.orgId,
          p_actor_id: world.users.admin.id,
          p_target_type: 'job',
          p_target_id: jobId,
          p_expected_version: version,
          p_to_state: state,
          p_reason: null,
          p_override_gates: false,
        }),
      )
      .throwOnError();
}

async function approveReport(
  world: TestWorld,
  target: { jobId?: string; projectId?: string },
): Promise<void> {
  const admin = createAdminClient();
  const report = randomUUID();
  const revision = {
    p_organization_id: world.orgId,
    p_actor_id: world.users.admin.id,
    p_artifact_id: report,
    p_revision_id: report,
  };
  await admin
    .rpc(
      'create_work_artifact_revision',
      rpcArgs('create_work_artifact_revision', {
        ...revision,
        p_actor_id: world.users.employee.id,
        p_expected_version: 0,
        p_job_id: target.jobId ?? null,
        p_project_id: target.projectId ?? null,
        p_kind: 'work_report',
        p_visibility: 'customer_facing',
        p_captured_at: new Date().toISOString(),
        p_title: REPORT.title,
        p_content: {
          performedWork: REPORT.performedWork,
          visitStartedAt: new Date(Date.now() - 3 * HOUR_MS).toISOString(),
          visitEndedAt: new Date(Date.now() - HOUR_MS).toISOString(),
        },
        p_corrects_revision_id: null,
        p_correction_reason: null,
        p_submit: true,
        p_submit_action_id: randomUUID(),
      }),
    )
    .throwOnError();
  await admin
    .rpc(
      'record_work_artifact_action',
      rpcArgs('record_work_artifact_action', {
        ...revision,
        p_action_id: randomUUID(),
        p_expected_version: 1,
        p_action_type: 'internal_approved',
        p_reason: null,
        p_comment: null,
        p_responsibility_snapshot: {},
        p_customer_context: {},
        p_signature_document_id: null,
      }),
    )
    .throwOnError();
}
