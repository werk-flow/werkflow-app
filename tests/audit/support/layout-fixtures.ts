import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@werkflow/database-types';
import type { CheckpointValues } from '../../../lib/testing/spec-support/checkpoints';
import { equipmentCreateSchema } from '../../../lib/installed-equipment/validation';
import { serviceCaseCreateSchema } from '../../../lib/service-cases/validation';
import { rpcArgs } from '../../../lib/supabase/rpc-args';
import type { Locator, Page } from '@playwright/test';
import { worldName } from '../../../lib/testing/seed-world-plan';
import { requireEnv } from '../../golden/support/env';
import { testSupabaseClientOptions } from '../../golden/support/client-options';
import { equipmentListSearch, SERVICE_AREA_HEADER } from '../../golden/support/steps/service-area';
import { TIME_AREA_HEADER } from '../../golden/support/steps/time-area';
import type { TestWorld } from '../../golden/support/world';
import { auditCheckpoint, saveAuditCheckpoint } from './checkpoints';

type LayoutDetails = NonNullable<CheckpointValues['layout.details']>;

/** The area layouts with a shared header: title, subpage navigation and the subpage the audit visits. */
const AREA_HEADERS = {
  time: TIME_AREA_HEADER,
  service: SERVICE_AREA_HEADER,
} as const;
type AreaWithHeader = keyof typeof AREA_HEADERS;

export function areaHeaderTitle(header: Locator, area: AreaWithHeader): Locator {
  return header.getByRole('heading', { level: 1, name: AREA_HEADERS[area].title, exact: true });
}

export function areaNavigation(header: Locator, area: AreaWithHeader): Locator {
  return header.getByRole('navigation', { name: AREA_HEADERS[area].navigation, exact: true });
}

export function areaDestination(page: Page, area: AreaWithHeader): Locator {
  if (area === 'service') return equipmentListSearch(page);
  return page.getByRole('heading', { level: 2, name: AREA_HEADERS[area].subpageHeading, exact: true });
}

/**
 * The date and time pair of a DateTimeField, found from its date picker's id.
 * A `has` locator is queried inside each match, so it starts at the page.
 */
export function dateTimeFieldGrid(scope: Locator, datePickerId: string): Locator {
  return scope.getByTestId('date-time-field-grid').filter({ has: scope.page().locator(`#${datePickerId}`) });
}

type LayoutRecord =
  | 'client'
  | 'project'
  | 'job'
  | 'nestedJob'
  | 'request'
  | 'equipment'
  | 'serviceCase'
  | 'offer';

/**
 * The names a skeleton sweep gives its records: per record type, a name of median length
 * among the made-up company's (`tests/audit/support/company/`). A loading screen reserves
 * the room a usual title needs; the long world names below prove wrapping in every other
 * layout audit, which opens each record page at 375 px.
 */
const ORDINARY_NAMES: Record<LayoutRecord, string> = {
  client: 'Bäckerei & Konditorei Wiesner GmbH',
  project: 'Kinderwaschraum mit zwei Waschrinnen',
  job: 'Trinkwasserstränge Haus 4 und 5 erneuern',
  nestedJob: 'Alte Gaskessel und Verteiler demontieren',
  request: 'Küchenarmatur aus dem Internet einbauen',
  equipment: 'Gas-Brennwertgerät im Hauswirtschaftsraum',
  serviceCase: 'Heizung im 3. Stock wird nicht warm',
  offer: 'Austausch der Umwälzpumpen und hydraulischer Abgleich',
};

export function layoutNames(world: TestWorld): Record<LayoutRecord, string> {
  if (world.auditGroup?.startsWith('layout/skeletons-')) return ORDINARY_NAMES;
  return {
    client: worldName('Layout Heizungsbau Kunde', world.runId),
    project: worldName('Layout Modernisierung Heizungsanlage', world.runId),
    job: worldName('Layout Wartung und Sicherheitsprüfung', world.runId),
    nestedJob: worldName('Layout Montage und Inbetriebnahme', world.runId),
    request: worldName('Layout Anfrage zur Heizungsmodernisierung', world.runId),
    equipment: worldName('Layout Wärmeerzeuger im Technikraum', world.runId),
    serviceCase: worldName('Layout Heizungsstörung mit Kundenrückfrage', world.runId),
    offer: worldName('Layout Angebot Austausch Gastherme', world.runId),
  };
}

/**
 * The layout audits, the acceptance captures, the visual references and the drift checks own their
 * worlds; no other group seeds these rows.
 */
export function isSurfaceAuditWorld(world: TestWorld): boolean {
  return Boolean(
    world.auditGroup?.startsWith('layout/') ||
      world.auditGroup?.startsWith('visual/acceptance-') ||
      world.auditGroup?.startsWith('visual/drift-') ||
      world.auditGroup === 'visual/references.spec.ts',
  );
}

/** Creates page inputs only. These cases prove rendered layout, not creation workflows. */
export async function prepareLayoutDetails(world: TestWorld): Promise<LayoutDetails> {
  if (!isSurfaceAuditWorld(world)) throw new Error('Layout fixtures require their owning audit world.');
  const server = createClient<Database>(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('SUPABASE_SECRET_KEY'),
    testSupabaseClientOptions,
  );
  const existing = auditCheckpoint('layout.details');
  if (existing) {
    const { data, error } = await server
      .from('clients')
      .select('id')
      .eq('id', existing.clientId)
      .eq('organization_id', world.orgId)
      .single();
    if (error || !data) throw new Error('Retained layout fixtures no longer belong to this world.');
    return existing;
  }
  const names = layoutNames(world);
  const clientId = randomUUID();
  const siteId = randomUUID();
  const projectId = randomUUID();
  const jobId = randomUUID();
  const nestedJobId = randomUUID();
  const requestId = randomUUID();
  // A random id is wider or narrower by its characters, so a page needs one line more in one run than in the next.
  // A skeleton sweep compares heights and takes a number of fixed width.
  const longNumber = world.auditGroup?.startsWith('layout/skeletons-') ? '0'.repeat(32) : world.runId;
  // Only this group measures the office's project page, whose loading page reserves one line for a number like
  // the app's own. Every other group keeps the long number, which proves that a page wraps it.
  const projectNumber =
    world.auditGroup === 'layout/skeletons-work-2.spec.ts' ? 'PRJ-2026-0901' : `PRJ-${longNumber}-LAYOUT`;
  const jobNumber = `AUF-${longNumber}-LAYOUT`;
  const nestedJobNumber = `AUF-${longNumber}-LAYOUT-P`;
  // All rows cascade from the already archived disposable organization. No
  // Auth users, storage objects or resources outside that ownership are created.
  await server
    .from('clients')
    .insert({ id: clientId, organization_id: world.orgId, name: names.client })
    .throwOnError();
  await server
    .from('client_sites')
    .insert({
      id: siteId,
      organization_id: world.orgId,
      client_id: clientId,
      name: 'Technikraum im Verwaltungsgebäude',
      street: 'Heizungsbauerstraße 125',
      postal_code: '10115',
      city: 'Berlin',
      created_by: world.users.admin.id,
      is_primary: true,
    })
    .throwOnError();
  await server
    .from('projects')
    .insert({
      id: projectId,
      organization_id: world.orgId,
      created_by: world.users.admin.id,
      client_id: clientId,
      site_id: siteId,
      name: names.project,
      project_number: projectNumber,
    })
    .throwOnError();
  await server
    .from('jobs')
    .insert([
      {
        id: jobId,
        organization_id: world.orgId,
        created_by: world.users.admin.id,
        client_id: clientId,
        site_id: siteId,
        title: names.job,
        job_number: jobNumber,
      },
      {
        id: nestedJobId,
        organization_id: world.orgId,
        created_by: world.users.admin.id,
        client_id: clientId,
        site_id: siteId,
        project_id: projectId,
        title: names.nestedJob,
        job_number: nestedJobNumber,
      },
    ])
    .throwOnError();
  await server
    .from('job_assignments')
    .insert(
      [jobId, nestedJobId].map((id) => ({
        job_id: id,
        organization_id: world.orgId,
        assigned_by: world.users.admin.id,
        user_id: world.users.employee.id,
      })),
    )
    .throwOnError();
  await server
    .from('client_requests')
    .insert({
      id: requestId,
      organization_id: world.orgId,
      client_id: clientId,
      site_id: siteId,
      created_by: world.users.admin.id,
      summary: names.request,
      details: 'Die bestehende Anlage soll geprüft und anschließend modernisiert werden.',
    })
    .throwOnError();
  const equipment = equipmentCreateSchema.parse({
    equipmentId: randomUUID(),
    idempotencyKey: randomUUID(),
    clientId,
    siteId,
    name: names.equipment,
    category: 'heat_generation',
    state: 'active',
    identifiers: [],
  });
  const { data: equipmentRow } = await server
    .rpc('create_installed_equipment', {
      p_actor_id: world.users.admin.id,
      p_equipment_id: equipment.equipmentId,
      p_idempotency_key: equipment.idempotencyKey,
      p_organization_id: world.orgId,
      p_payload: equipment,
    })
    .throwOnError();
  if (!equipmentRow) throw new Error('Layout equipment fixture returned no saved record.');
  const serviceCase = serviceCaseCreateSchema.parse({
    serviceCaseId: randomUUID(),
    idempotencyKey: randomUUID(),
    clientId,
    siteId,
    summary: names.serviceCase,
    originalStatement: 'Die Heizung bleibt kalt. Bitte einen Wartungstermin abstimmen.',
    chargeContext: 'unknown',
    equipmentIds: [equipment.equipmentId],
  });
  const { data: serviceRow } = await server
    .rpc('create_service_case', {
      p_actor_id: world.users.admin.id,
      p_service_case_id: serviceCase.serviceCaseId,
      p_idempotency_key: serviceCase.idempotencyKey,
      p_organization_id: world.orgId,
      p_payload: serviceCase,
    })
    .throwOnError();
  if (!serviceRow) throw new Error('Layout service fixture returned no saved record.');
  const { data: offerId } = await server
    .rpc(
      'create_offer',
      rpcArgs('create_offer', {
        p_actor_id: world.users.admin.id,
        p_organization_id: world.orgId,
        p_attempt_key: randomUUID(),
        p_title: names.offer,
        p_client_id: clientId,
        p_site_id: siteId,
        p_contact_id: null,
        p_work_kind: null,
        p_work_id: null,
      }),
    )
    .throwOnError();
  if (!offerId) throw new Error('Layout offer fixture returned no saved record.');
  const { data: invoiceId } = await server
    .rpc(
      'create_invoice',
      rpcArgs('create_invoice', {
        p_actor_id: world.users.admin.id,
        p_organization_id: world.orgId,
        p_attempt_key: randomUUID(),
        p_client_id: clientId,
        p_work_kind: null,
        p_work_id: null,
      }),
    )
    .throwOnError();
  if (!invoiceId) throw new Error('Layout invoice fixture returned no saved record.');
  const result = {
    clientId,
    requestId,
    projectId,
    projectNumber,
    jobId,
    jobNumber,
    nestedJobNumber,
    equipmentNumber: equipmentRow.equipment_number,
    caseNumber: serviceRow.case_number,
    offerId,
    invoiceId,
  };
  saveAuditCheckpoint('layout.details', result);
  return result;
}
