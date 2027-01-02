import { randomUUID } from 'node:crypto';
import { expect, type Locator } from '@playwright/test';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { chargingInputsSchema, resolveChargingPricing } from '../../../../lib/orders/charging-basis';
import { toJson } from '../../../../lib/supabase/json';
import { berlinDateAtOffset } from '../../../golden/support/date-ownership';
import { seedFestpreisStep } from '../../../golden/support/db/billing-steps';
import { createAdminClient } from '../../../golden/support/db/shared';
import { seedJob, seedJobAssignment } from '../../../golden/support/db/work';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type SetCapture } from '../acceptance-sets';
import type { SurfaceDestination } from '../surface-routes';
import { surfaceFixture } from '../surface-fixtures';

// Stays after its review: the owner kept this money set on 1 January 2027 (werk-flow/werkflow-planning#1565).
//
// werk-flow/werkflow-planning#758: „Abrechnung prüfen“ and „Alles Offene
// abrechnen“ on a job without an offer, by its Abrechnungsgrundlage. Each
// state owns its job, named after a street no other set uses.
const FESTPREIS = 'Spülkasten Mispelweg';
const AUFWAND = 'Heizung Mispelweg';

type Kind = 'festpreis' | 'nach_aufwand';

const jobNumberOf = (world: TestWorld, kind: Kind) =>
  `MIS-${kind === 'festpreis' ? 'F' : 'A'}-${world.runId}`;

/** The id of a job without an offer whose Abrechnungsgrundlage the office recorded as `kind`, as its save does. */
async function basisJob(world: TestWorld, kind: Kind): Promise<string> {
  const title = kind === 'festpreis' ? FESTPREIS : AUFWAND;
  return surfaceFixture(world, `acceptance.billing-charging-basis.${kind}`, async () => {
    const admin = createAdminClient();
    const id = await seedJob({
      orgId: world.orgId,
      actorId: world.users.buero.id,
      jobNumber: jobNumberOf(world, kind),
      title: `${title} ${world.runId}`,
    });
    const today = getBusinessTodayIso();
    const { data: inputs } = await admin
      .rpc('get_work_charging_inputs', {
        p_organization_id: world.orgId,
        p_kind: 'job',
        p_work_id: id,
        p_on_date: today,
      })
      .throwOnError();
    await admin
      .rpc('record_work_charging_basis', {
        p_actor_id: world.users.buero.id,
        p_organization_id: world.orgId,
        p_work_kind: 'job',
        p_work_id: id,
        p_expected_version: 0,
        p_attempt_key: randomUUID(),
        p_kind: kind,
        p_ordered_by_name: 'Erika Musterfrau',
        p_ordered_on: today,
        p_order_channel: 'telefon',
        p_note: '',
        ...(kind === 'festpreis'
          ? { p_fixed_price_cents: 48_000, p_fixed_price_text: 'Spülkasten tauschen inklusive Montage' }
          : { p_pricing: toJson(resolveChargingPricing(chargingInputsSchema.parse(inputs))) }),
      })
      .throwOnError();
    return id;
  });
}

async function jobPage(world: TestWorld): Promise<SurfaceDestination> {
  await basisJob(world, 'festpreis');
  return {
    route: `/auftraege/${encodeURIComponent(jobNumberOf(world, 'festpreis'))}`,
    heading: `${FESTPREIS} ${world.runId}`,
  };
}

async function festpreisReview(world: TestWorld): Promise<SurfaceDestination> {
  const id = await basisJob(world, 'festpreis');
  return { route: `/auftraege/abrechnung/auftrag/${id}`, heading: `${FESTPREIS} ${world.runId}` };
}

async function aufwandReview(world: TestWorld): Promise<SurfaceDestination> {
  const id = await basisJob(world, 'nach_aufwand');
  return { route: `/auftraege/abrechnung/auftrag/${id}`, heading: `${AUFWAND} ${world.runId}` };
}

/** The section with its review entries rendered. */
async function basisSection(scope: Locator): Promise<void> {
  const section = scope.getByRole('region', { name: 'Abrechnungsgrundlage' });
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByRole('link', { name: 'Abrechnung prüfen' })).toBeVisible();
  await expect(section.getByRole('button', { name: 'Alles Offene abrechnen' })).toBeVisible();
}

/** The Festpreis row with what remains of it. */
async function festpreisRow(scope: Locator): Promise<void> {
  await expect(scope.getByRole('group', { name: /^Festpreis: / }).getByText('Offen 480,00 €')).toBeVisible();
}

/** A part beyond what remains: „Schritt speichern“ marks and focuses only „Betrag netto“. */
async function partTooLarge(scope: Locator): Promise<void> {
  const row = scope.getByRole('group', { name: /^Festpreis: / });
  const amount = row.getByRole('textbox', { name: 'Betrag netto' });
  if (!(await amount.isVisible())) {
    await row.getByRole('combobox', { name: 'Entscheidung' }).click();
    await scope.page().getByRole('option', { name: 'Abrechenbar', exact: true }).click();
  }
  await amount.fill('500,00');
  await scope.getByRole('button', { name: 'Schritt speichern' }).click();
  await expect(row.getByText('Gib einen Betrag bis 480,00 € an.')).toBeVisible();
  await expect(amount).toBeFocused();
}

/** The note of the version „nach Aufwand“ among the facts of the work. */
async function aufwandNote(scope: Locator): Promise<void> {
  await expect(scope.getByText(/^Fassung 1: nach Aufwand\./)).toBeVisible();
  await expect(scope.getByText('Noch keine freigegebene Zeit.')).toBeVisible();
}

const both = { widths: [1280, 375], schemes: ['light', 'dark'] } as const;
const review = '/auftraege/abrechnung/[targetType]/[targetId]';

/**
 * werk-flow/werkflow-planning#758 of 2026-12-04: the Abrechnungsgrundlage
 * section of a job without an offer with „Abrechnung prüfen“ and „Alles
 * Offene abrechnen“; the review of a Festpreis with what remains of it, and a
 * part beyond it refused; the review of a job „nach Aufwand“. Before the
 * change the section offered neither, and the review said „Noch kein
 * Auftragsumfang“.
 */
function officeCaptures(role: 'admin' | 'buero'): SetCapture[] {
  return [
    {
      id: `${role}-grundlage-abrechnen`,
      role,
      route: '/auftraege/[jobNumber]',
      view: { kind: 'page' },
      ...both,
      destination: jobPage,
      act: basisSection,
    },
    {
      id: `${role}-festpreis-pruefen`,
      role,
      route: review,
      view: { kind: 'page' },
      ...both,
      destination: festpreisReview,
      act: festpreisRow,
    },
    {
      id: `${role}-festpreis-zu-hoch`,
      role,
      route: review,
      view: { kind: 'page' },
      ...both,
      destination: festpreisReview,
      act: partTooLarge,
    },
    {
      id: `${role}-nach-aufwand-pruefen`,
      role,
      route: review,
      view: { kind: 'page' },
      ...both,
      destination: aufwandReview,
      act: aufwandNote,
    },
  ];
}

// werk-flow/werkflow-planning#1409: time omitted from a Festpreis review, with and without approved rows.
function timeReview(id: 'open' | 'pending' | 'both', offset: number): SetCapture {
  return {
    id: `time-${id}`,
    role: id === 'pending' ? 'admin' : 'buero',
    route: review,
    view: { kind: 'page' },
    ...both,
    reveal: 'Arbeitszeit und Fahrtzeit',
    async destination(world) {
      const title = `Spülkasten Birkenweg ${-offset}`;
      const jobId = await seedJob({
        orgId: world.orgId,
        actorId: world.users.buero.id,
        jobNumber: `BIR-${id}-${world.runId}`,
        title,
      });
      await seedJobAssignment({
        orgId: world.orgId,
        actorId: world.users.buero.id,
        jobId,
        userId: world.users.employee.id,
      });
      await seedFestpreisStep(world, jobId);
      const day = berlinDateAtOffset(offset);
      const point = (entry_type: string, hour: string, status: 'pending' | 'approved') => ({
        organization_id: world.orgId,
        user_id: world.users.employee.id,
        job_id: jobId,
        is_manual: true,
        entry_type,
        timestamp: `${day}T${hour}:00:00Z`,
        status,
      });
      await createAdminClient()
        .from('time_entries')
        .insert([
          ...(id === 'both'
            ? [point('clock_in', '06', 'approved'), point('clock_out', '07', 'approved')]
            : []),
          ...(id !== 'open' ? [point('clock_in', '08', 'pending'), point('clock_out', '09', 'pending')] : []),
          ...(id !== 'pending' ? [point('clock_in', '10', 'approved')] : []),
        ])
        .throwOnError();
      return { route: `/auftraege/abrechnung/auftrag/${jobId}`, heading: title };
    },
  };
}

acceptanceSet({
  id: 'billing-charging-basis-2026-12-04',
  captures: [
    ...officeCaptures('admin'),
    ...officeCaptures('buero'),
    timeReview('open', -11),
    timeReview('pending', -12),
    timeReview('both', -13),
  ],
  standalone: [],
});
