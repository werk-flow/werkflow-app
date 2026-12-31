import { skeletonGeometryExcluded } from '../../../lib/testing/skeleton-geometry/exclusions';
import { SKELETON_EVIDENCE_DIRECTORY } from '../../../lib/testing/skeleton-geometry/comparison';
import { resolve } from 'node:path';
import { writeJsonAtomically } from '../../../lib/testing/runner/file-lock';
import { browserRunPaths } from '../../../lib/testing/runs/run-paths';
import { seedCompletedMaintenanceVisit } from '../../golden/support/db/maintenance-visits';
import { seedCustomer } from '../../golden/support/db/customers';
import { seedInstalledEquipment, seedMaintenancePlan } from '../../golden/support/db/service';
import { createAdminClient } from '../../golden/support/db/shared';
import { seedPublishedWorkTemplate } from '../../golden/support/db/work';
import { currentRunKey } from '../../golden/support/run-state';
import { expect, type TestInfo } from '@playwright/test';
import baseline from '../../../lib/testing/skeleton-geometry/baseline.json';
import {
  frameBreaches,
  skeletonFrameBreaches,
  type LoadingFrame,
} from '../../../lib/testing/skeleton-geometry/geometry';
import type { CaptureSpec } from './acceptance-rounds';
import { prepareLayoutDetails } from './layout-fixtures';
import { surfaceFixture, type SurfaceContext } from './surface-fixtures';
import { loadingGeometryJourney } from './acceptance-states';
import { readSkeletonGeometry, stopSkeletonGeometry } from '../../../lib/testing/skeleton-geometry/recorder';
import { accountingWrite, invoiceCases } from '../../../lib/settings/accounting';
import { expectReady, writeCapture } from './acceptance-captures';
import { switchScheme } from '../../../lib/testing/scheme';

/**
 * The billing review writes its job's number beside the step, where the world's long number wraps like no
 * number of the app. The page opens by id, so its address survives. A route that carries the number does not
 * belong here: the layout checkpoint keeps the long one.
 */
async function giveOrdinaryJobNumber({ world }: SurfaceContext): Promise<void> {
  const { jobId } = await prepareLayoutDetails(world);
  await createAdminClient()
    .from('jobs')
    .update({ job_number: 'AUF-2026-0901' })
    .eq('id', jobId)
    .eq('organization_id', world.orgId)
    .select('id')
    .single()
    .throwOnError();
}

/**
 * Creating a request in the app writes its first history entry with it, so no real request lacks one.
 * Every role's case shares the world, so a later case finds the entry already there.
 */
async function giveRequestItsFirstEntry({ world }: SurfaceContext): Promise<void> {
  const { requestId } = await prepareLayoutDetails(world);
  const server = createAdminClient();
  const { count } = await server
    .from('client_request_events')
    .select('id', { count: 'exact', head: true })
    .eq('request_id', requestId)
    .eq('organization_id', world.orgId)
    .throwOnError();
  if (count) return;
  await server
    .from('client_request_events')
    .insert({
      organization_id: world.orgId,
      request_id: requestId,
      event_type: 'created',
      created_by: world.users.admin.id,
    })
    .throwOnError();
}

/**
 * The loading frame leaves room for the sentence that names the last save and for the accounts of the usual
 * tax rates. A company sees the page without them only until its first save. The sentence also names who
 * saved, so the admin gets an ordinary name: the world's longest one takes a line more. Every role's case
 * shares the world, and the fixed attempt key makes a later case's save the same one.
 */
async function giveAccountingItsFirstSave({ world }: SurfaceContext): Promise<void> {
  const usual = [0, 1, 2, 3, 4, 6];
  const { settings, accounts } = accountingWrite(
    {
      adviser: '1234',
      client: '123',
      chart: 'SKR03',
      reversal: 'general_reversal',
      length: '4',
      month: '1',
      from: '2026-01-01',
      accounts: invoiceCases.map((_, i) => ({ number: usual.includes(i) ? String(8000 + i) : '', key: '' })),
    },
    { customer_payments_from: null, supplier_payments_from: null, supplier_invoices_from: null },
    [],
  );
  const server = createAdminClient();
  await server
    .from('profiles')
    .update({ first_name: 'Greta', last_name: 'Golden' })
    .eq('id', world.users.admin.id)
    .select('id')
    .single()
    .throwOnError();
  await server
    .rpc('save_accounting_mapping', {
      p_actor_id: world.users.admin.id,
      p_organization_id: world.orgId,
      p_expected_version: 0,
      p_attempt_key: '40000000-0000-4000-8000-000000001660',
      p_settings: settings,
      p_accounts: accounts,
    })
    .throwOnError();
}

/**
 * The loading page leaves room for six due visits and three completed ones without a bill. The company has
 * no maintenance otherwise, so its lists would end in the short empty state and pull up the section below.
 * Each completed visit's yearly plan brings its next due visit; three more plans bring the other three.
 */
async function giveMaintenanceItsOrdinaryWork({ world, businessDate }: SurfaceContext): Promise<void> {
  await surfaceFixture(world, 'service.ordinary-maintenance', async () => {
    const actor = { orgId: world.orgId, actorId: world.users.admin.id };
    for (const [index, customerName] of ['Familie Nowak', 'Familie Fischer', 'Familie Brandt'].entries())
      await seedCompletedMaintenanceVisit({
        ...actor,
        customerName,
        jobNumber: `AUF-2026-091${index}`,
        businessDate,
      });
    const site = 'Heizraum';
    const customer = await seedCustomer({
      ...actor,
      name: 'Familie Seidel',
      sites: [{ name: site, street: 'Hofweg 2', postalCode: '10117', city: 'Berlin', isPrimary: true }],
    });
    const siteId = customer.siteIds.get(site);
    if (!siteId) throw new Error('The maintenance customer has no work site.');
    const location = { clientId: customer.clientId, siteId };
    const template = await seedPublishedWorkTemplate({
      ...actor,
      name: 'Heizungswartung',
      targetType: 'job',
      items: [{ content: 'Anlage fachgerecht warten' }],
    });
    for (const name of ['Gastherme', 'Wärmepumpe', 'Lüftung']) {
      const equipment = await seedInstalledEquipment({ ...actor, ...location, name });
      await seedMaintenancePlan({
        ...actor,
        ...location,
        templateVersionId: template.versionId,
        equipmentIds: [equipment.id],
        effectiveFromDate: businessDate,
        firstDueDate: businessDate,
        intervalMonths: 24,
        businessDate,
      });
    }
    return customer.clientId;
  });
}

/** A role, route, tab and viewport cannot borrow another view's exceptions. */
export async function captureSkeletonGeometry(
  context: SurfaceContext,
  testInfo: TestInfo,
  set: string,
  capture: CaptureSpec,
): Promise<void> {
  // Keep the inventoried case registered, but collect no geometry for an excluded route.
  if (skeletonGeometryExcluded(capture.route)) return;
  if (capture.route === '/auftraege/abrechnung/[targetType]/[targetId]') await giveOrdinaryJobNumber(context);
  if (capture.route === '/anfragen/[requestId]') await giveRequestItsFirstEntry(context);
  if (capture.route === '/einstellungen/buchhaltung') await giveAccountingItsFirstSave(context);
  if (capture.route === '/service/wartung') await giveMaintenanceItsOrdinaryWork(context);
  const accepted: readonly string[] = baseline;
  const view = capture.view;
  if (view.kind === 'dialog') throw new Error('Skeleton geometry audits page and tab frames.');
  for (const width of capture.widths) {
    for (const scheme of capture.schemes) {
      await switchScheme(context.page, scheme);
      const phases = new Map<'loading' | 'ready', LoadingFrame>();
      let missingFrame = false;
      try {
        await loadingGeometryJourney(
          context,
          view,
          width,
          async (phase) => {
            if (phase === 'ready') await expectReady(context.page, context.page.getByRole('main'), view.kind);
            phases.set(phase, await readSkeletonGeometry(context.page));
            await writeCapture(
              context.page,
              testInfo,
              set,
              {
                id: `${capture.id}${phase === 'loading' ? '-loading' : ''}`,
                role: capture.role,
                view: view.kind,
                // Geometry rounds measure frames; the acceptance rounds own the one-primary limit.
                primaryView: null,
              },
              context.route,
              width,
              scheme,
              // The acceptance rounds own the interaction audit of these pages, as they own the one-primary limit.
              null,
              scheme === capture.schemes.at(-1),
            );
          },
          () => {
            missingFrame = true;
          },
        );
        expect(new URL(context.page.url()).pathname).toBe(context.route);
        const frames = await stopSkeletonGeometry(context.page);
        const loading = phases.get('loading');
        const ready = phases.get('ready');
        if (!loading || !ready) throw new Error(`The journey missed a ${scheme} capture phase.`);
        const problems = [
          ...(missingFrame ? ['loading:missing-page-skeleton'] : []),
          ...[
            ...new Set([
              ...(missingFrame ? [] : frameBreaches(loading, ready)),
              ...skeletonFrameBreaches(frames, ready),
            ]),
          ].map((part) => `geometry:${part}`),
          ...(view.kind === 'tab' && frames.some((frame) => frame.skeletons.header || !frame.headerRetained)
            ? ['tab:page-header-skeleton']
            : []),
        ];
        const prefix = `${capture.role}|${capture.route}|${view.kind === 'tab' ? `tab:${view.value}` : 'page'}|${width}|${scheme}|`;
        const breaches = problems.map((problem) => `${prefix}${problem}`);
        await writeMeasurement(testInfo, `${capture.id}-${width}-${scheme}.json`, {
          key: prefix,
          breaches,
          missingFrame,
          loading,
          ready,
          frames,
        });
        expect
          .soft(
            breaches.filter((breach) => !accepted.includes(breach)),
            'Frame parts move at most 8 CSS px; every page shows a skeleton; tabs keep their header',
          )
          .toEqual([]);
      } finally {
        await context.page.evaluate(() => window.__skeletonGeometry?.stop());
      }
    }
  }
}

/** Passed runs retain these measurements too, so stability checks compare known as well as unknown keys. */
async function writeMeasurement(
  testInfo: TestInfo,
  file: string,
  measurement: {
    key: string;
    breaches: string[];
    missingFrame: boolean;
    loading: LoadingFrame;
    ready: LoadingFrame;
    frames: LoadingFrame[];
  },
): Promise<void> {
  const run = browserRunPaths(resolve(__dirname, '../../..'), currentRunKey());
  const path = resolve(run.directory, SKELETON_EVIDENCE_DIRECTORY, file);
  writeJsonAtomically(path, { key: measurement.key, breaches: measurement.breaches });
  await testInfo.attach('skeleton-geometry.json', {
    body: JSON.stringify(measurement),
    contentType: 'application/json',
  });
}
