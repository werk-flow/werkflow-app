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

type Server = ReturnType<typeof createAdminClient>;

/** A customer with a phone number, a named site and a contact; an admin and an employee with ordinary names. */
export async function giveCustomerUsualContact(
  server: Server,
  world: TestWorld,
  { clientId, siteId, contactId }: { clientId: string; siteId: string; contactId: string },
): Promise<void> {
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
  await server
    .from('client_contacts')
    .insert({
      id: contactId,
      organization_id: world.orgId,
      created_by: world.users.admin.id,
      client_id: clientId,
      name: 'Alex Beispiel',
      role: 'Hausverwaltung',
      phone: '0000 234567',
    })
    .throwOnError();
}

/** Plans each article, which the store covers, on each job or project. */
export async function planUsualMaterial(
  server: Server,
  world: TestWorld,
  articles: readonly string[],
  targets: readonly { p_job_id: string | null; p_project_id: string | null }[],
): Promise<void> {
  const actor = { p_organization_id: world.orgId, p_actor_id: world.users.admin.id };
  for (const name of articles) {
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
    for (const target of targets) {
      await server
        .rpc(
          'plan_job_material',
          rpcArgs('plan_job_material', {
            ...actor,
            ...target,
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
}

/** Three files on each job or project. A folder holds a name once, so all work of the world shares the files. */
export async function linkUsualDocuments(
  server: Server,
  world: TestWorld,
  targets: readonly ({ job_id: string } | { project_id: string })[],
): Promise<void> {
  const { data: existing } = await server
    .from('documents')
    .select('id, display_name')
    .eq('organization_id', world.orgId)
    .is('folder_id', null)
    .is('deleted_at', null)
    .in('display_name', DOCUMENTS)
    .throwOnError();
  const missing = DOCUMENTS.filter((name) => !existing.some((file) => file.display_name === name));
  const added = missing.map((name) => {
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
  if (added.length) await server.from('documents').insert(added).throwOnError();
  await server
    .from('document_links')
    .insert(
      targets.flatMap((target) =>
        [...existing, ...added].map(({ id }) => ({
          organization_id: world.orgId,
          document_id: id,
          ...target,
          created_by: world.users.admin.id,
        })),
      ),
    )
    .throwOnError();
}

/** Working hours for the visits, so the person has no conflict that adds lines. */
export async function giveUsualWorkingHours(world: TestWorld): Promise<void> {
  await giveEmployeesWorkSchedules({
    organizationId: world.orgId,
    actorUserId: world.users.admin.id,
    validFrom: '2020-01-01',
    weekdayMinutes: 480,
    weekendMinutes: 0,
    note: 'Layout',
  });
}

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

  const contactId = randomUUID();
  await giveCustomerUsualContact(server, world, { clientId, siteId: first.site_id, contactId });
  await planUsualMaterial(
    server,
    world,
    ARTICLES,
    jobs.map((job) => ({ p_job_id: job.id, p_project_id: null })),
  );
  await linkUsualDocuments(
    server,
    world,
    jobs.map((job) => ({ job_id: job.id })),
  );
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

  await giveUsualWorkingHours(world);
  // A day of its own for each visit, more than a week ahead, so no label reads „Morgen“.
  let planned_date = berlinDateAtOffset(7);
  for (const { id, job_number } of jobs) {
    planned_date = workday({ today: planned_date }, 1);
    await server
      .from('jobs')
      .update({
        planned_date,
        planned_time: '08:00',
        description: DESCRIPTION,
        contact_id: contactId,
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
