import { randomUUID } from 'node:crypto';
import { rpcArgs } from '../../../lib/supabase/rpc-args';
import { berlinDateAtOffset } from '../../golden/support/date-ownership';
import { giveEmployeesWorkSchedules } from '../../golden/support/db/personnel';
import { createAdminClient } from '../../golden/support/db/shared';
import type { TestWorld } from '../../golden/support/world';
import { workday } from './company/records';
import { prepareLayoutDetails } from './layout-fixtures';
import { giveEmployeeOrdinaryName } from './ordinary-employee';

const ARTICLES = ['Kupferrohr 15 mm', 'Pressfitting 15 mm', 'Thermostatventil', 'Rohrschelle 15 mm'];
const DOCUMENTS = ['Grundriss Obergeschoss', 'Datenblatt Heizkörper', 'Auftragsbestätigung'];

// Two lines shorter on the phone than an ordinary description, because the world's long job number takes two more.
const DESCRIPTION = 'Den Betriebsdruck der Anlage kontrollieren.';
// One line on the phone: the world's long project number already takes a second one, as no real number does.
const NESTED_TITLE = 'Heizkessel erneuern';

/**
 * The office's job page reserves the lines an ordinary job fills: a visit with a date and a person, a contact,
 * planned material the store covers, documents, and in a project its lead. The layout job has none of them, so its
 * page would end far above any real one. Every role's case shares the world, so a later case finds them there.
 */
export async function giveJobsTheirUsualRows(world: TestWorld): Promise<void> {
  const { clientId, projectId, jobId, nestedJobNumber } = await prepareLayoutDetails(world);
  const server = createAdminClient();
  const actor = { p_organization_id: world.orgId, p_actor_id: world.users.admin.id };
  const { data: jobs } = await server
    .from('jobs')
    .select('id, site_id, planned_date, job_number')
    .eq('organization_id', world.orgId)
    .or(`id.eq.${jobId},job_number.eq.${nestedJobNumber}`)
    .throwOnError();
  const [first] = jobs;
  if (jobs.length !== 2 || !first?.site_id) throw new Error('The layout jobs or their site are missing.');
  if (jobs.every((job) => job.planned_date)) return;
  const siteId = first.site_id;

  await giveEmployeeOrdinaryName(world);
  await server
    .from('profiles')
    .update({ first_name: 'Greta', last_name: 'Golden' })
    .eq('id', world.users.admin.id)
    .select('id')
    .single()
    .throwOnError();
  await server
    .from('clients')
    .update({ phone: '0000 123456' })
    .eq('id', clientId)
    .select('id')
    .single()
    .throwOnError();
  await server
    .from('client_sites')
    .update({ name: 'Werkhalle Nord', access_notes: 'über den Hof' })
    .eq('id', siteId)
    .select('id')
    .single()
    .throwOnError();
  const { data: contact } = await server
    .from('client_contacts')
    .insert({
      organization_id: world.orgId,
      created_by: world.users.admin.id,
      client_id: clientId,
      name: 'Alex Beispiel',
      role: 'Hausverwaltung',
      phone: '0000 234567',
    })
    .select('id')
    .single()
    .throwOnError();

  for (const name of ARTICLES) {
    const { data: article } = await server
      .rpc(
        'save_inventory_item',
        rpcArgs('save_inventory_item', {
          ...actor,
          p_item_id: null,
          p_item: {
            item_type: 'material',
            name,
            unit: 'piece',
            is_billable: true,
            global_minimum_stock: 0,
            track_quantity: true,
            track_individual_assets: false,
          },
          p_supplier_name: null,
          p_barcode: null,
          p_initial_location_id: world.inventory.locationId,
          p_initial_quantity: 40,
        }),
      )
      .throwOnError();
    for (const job of jobs) {
      await server
        .rpc(
          'plan_job_material',
          rpcArgs('plan_job_material', {
            ...actor,
            p_job_id: job.id,
            p_project_id: null,
            p_item_id: article.id,
            p_planned_quantity: 4,
            p_preferred_location_id: world.inventory.locationId,
            p_notes: null,
            p_source_kind: null,
            p_source_id: null,
          }),
        )
        .throwOnError();
    }
  }

  const documents = DOCUMENTS.map((name) => {
    const id = randomUUID();
    return {
      id,
      organization_id: world.orgId,
      uploaded_by: world.users.admin.id,
      storage_path: `${world.orgId}/layout/${id}/document.pdf`,
      original_file_name: 'document.pdf',
      display_name: name,
      mime_type: 'application/pdf',
      size_bytes: 1,
      category: 'other' as const,
    };
  });
  await server.from('documents').insert(documents).throwOnError();
  await server
    .from('document_links')
    .insert(
      jobs.flatMap((job) =>
        documents.map(({ id }) => ({
          organization_id: world.orgId,
          document_id: id,
          job_id: job.id,
          created_by: world.users.admin.id,
        })),
      ),
    )
    .throwOnError();

  await server
    .rpc(
      'name_work_lead',
      rpcArgs('name_work_lead', {
        ...actor,
        p_project_id: projectId,
        p_job_id: null,
        p_lead_user_id: world.users.employee.id,
        p_expected_lead_id: null,
      }),
    )
    .throwOnError();

  // Working hours and a day of its own for each visit, so the person has no conflict that adds lines.
  await giveEmployeesWorkSchedules({
    organizationId: world.orgId,
    actorUserId: world.users.admin.id,
    validFrom: '2020-01-01',
    weekdayMinutes: 480,
    weekendMinutes: 0,
    note: 'Layout',
  });
  // More than a week ahead, so no label reads „Morgen“.
  let planned_date = berlinDateAtOffset(7);
  for (const { id, job_number } of jobs) {
    planned_date = workday({ today: planned_date }, 1);
    await server
      .from('jobs')
      .update({
        planned_date,
        planned_time: '08:00',
        description: DESCRIPTION,
        contact_id: contact.id,
        ...(job_number === nestedJobNumber && { title: NESTED_TITLE }),
      })
      .eq('id', id)
      .eq('organization_id', world.orgId)
      .select('id')
      .single()
      .throwOnError();
  }

  // The date gave each job its visit. The app puts the job's people on it only when they are assigned after it.
  const { data: visits } = await server
    .from('planning_occurrences')
    .select('id')
    .in(
      'job_id',
      jobs.map((job) => job.id),
    )
    .eq('organization_id', world.orgId)
    .throwOnError();
  const { data: employee } = await server
    .from('employee_records')
    .select('id')
    .eq('user_id', world.users.employee.id)
    .eq('organization_id', world.orgId)
    .single()
    .throwOnError();
  await server
    .from('planning_occurrence_assignments')
    .insert(
      visits.map((visit) => ({
        organization_id: world.orgId,
        occurrence_id: visit.id,
        employee_record_id: employee.id,
        assigned_by: world.users.admin.id,
      })),
    )
    .throwOnError();
}
