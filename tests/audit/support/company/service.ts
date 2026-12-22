import { seedRunningOnCallShift } from '../../../golden/support/db/on-call';
import { completeMaintenanceVisit } from '../../../golden/support/db/maintenance-visits';
import {
  seedEquipmentJobLink,
  seedInstalledEquipment,
  seedMaintenanceCoverage,
  seedMaintenancePlan,
  seedMaintenanceVisitLink,
  seedServiceCase,
  seedServiceCaseJobLink,
} from '../../../golden/support/db/service';
import { seedPublishedWorkTemplate } from '../../../golden/support/db/work';
import { randomUUID } from 'node:crypto';
import { berlinInstant, day, type CompanySeed } from './records';

type Equipment = Pick<
  Parameters<typeof seedInstalledEquipment>[0],
  'name' | 'category' | 'manufacturer' | 'model' | 'serialNumber'
> & { key: string; customer: string; job?: string };

const EQUIPMENT: readonly Equipment[] = [
  {
    key: 'therme',
    customer: 'nowak',
    name: 'Gas-Brennwertgerät im Hauswirtschaftsraum',
    category: 'heat_generation',
    manufacturer: 'Thermowerk Beispiel',
    model: 'TB 19 Kompakt',
    serialNumber: 'TB19-2291-0047',
    job: 'therme',
  },
  {
    key: 'oelkessel',
    customer: 'brandstetter',
    name: 'Ölkessel mit Standspeicher',
    category: 'heat_generation',
    manufacturer: 'Kesselbau Muster',
    model: 'KM 27',
    serialNumber: 'KM27-88120',
    job: 'oelheizung',
  },
  {
    key: 'waermepumpe',
    customer: 'sonnenhang',
    name: 'Wärmepumpenkaskade auf dem Dach, Haus 3 bis 7',
    category: 'heat_generation',
    manufacturer: 'Thermowerk Beispiel',
    model: 'Kaskade 3 × 24',
    serialNumber: 'TBK-3024-1180',
    job: 'waermepumpe',
  },
  {
    key: 'lueftung',
    customer: 'fischer',
    name: 'Lüftungsgerät Werkstatthalle',
    category: 'ventilation',
    manufacturer: 'Luftwerk Muster',
    model: 'LW 4000',
    serialNumber: 'LW40-5512',
    job: 'lueftung',
  },
  {
    key: 'pumpe',
    customer: 'weg',
    name: 'Heizungsanlage mit drei Umwälzpumpen, Haus 414',
    category: 'heat_generation',
    manufacturer: 'Pumpenbau Beispiel',
    model: 'PB 40/10',
    serialNumber: 'PB4010-7731',
  },
  {
    key: 'enthaertung',
    customer: 'wiesner',
    name: 'Enthärtungsanlage der Backstube',
    category: 'water_and_sanitary_system',
    manufacturer: 'Wasserklar Muster',
    model: 'WK 60',
    serialNumber: 'WK60-0923',
  },
];

type Case = Pick<
  Parameters<typeof seedServiceCase>[0],
  'summary' | 'statement' | 'chargeContext' | 'accessInstructions' | 'triageNote'
> &
  Pick<Parameters<typeof seedServiceCaseJobLink>[0], 'status' | 'urgency'> & {
    key: string;
    customer: string;
    equipment: string;
    job?: string;
  };

const CASES: readonly Case[] = [
  {
    key: 'lueftung',
    customer: 'fischer',
    equipment: 'lueftung',
    summary: 'Lüftungsgerät läuft laut und schaltet ab',
    statement:
      'Seit Montag brummt die Lüftung in der Halle, nach einer Stunde geht sie aus. Wir müssen die Tore offen lassen.',
    chargeContext: 'expected_chargeable',
    accessInstructions: 'Anmeldung in der Werkstattannahme, Halle 2.',
    triageNote: 'Ventilatorlager defekt, Ersatzteil ist bestellt.',
    job: 'lueftung',
    status: 'follow_up_required',
    urgency: 'hoch',
  },
  {
    key: 'pumpe',
    customer: 'weg',
    equipment: 'pumpe',
    summary: 'Heizung im 3. Stock wird nicht warm',
    statement: 'Drei Mietparteien melden kalte Heizkörper, die Anlage im Keller zeigt eine Störung an.',
    chargeContext: 'suspected_contract',
    accessInstructions: 'Schlüssel beim Hausverwalter, Haus 414.',
    triageNote: 'Umwälzpumpe prüfen, Vertrag deckt die Anfahrt.',
    job: 'pumpe',
    status: 'visit_required',
  },
  {
    key: 'therme',
    customer: 'nowak',
    equipment: 'therme',
    summary: 'Warmwasser schwankt beim Duschen',
    statement: 'Beim Duschen wird das Wasser plötzlich kalt und dann wieder heiß.',
    chargeContext: 'suspected_warranty',
  },
];

/** The equipment at the customers, what is broken there, the maintenance that is due and who is on call. */
export async function seedService(seed: CompanySeed): Promise<void> {
  const { records } = seed;
  const actor = { orgId: seed.organizationId, actorId: seed.officeId };
  const at = (customer: string) => ({
    clientId: records.id('customer', customer),
    siteId: records.id('site', customer),
  });
  for (const { key, customer, job, ...equipment } of EQUIPMENT) {
    const saved = await seedInstalledEquipment({ ...actor, ...at(customer), ...equipment });
    records.add('equipment', key, saved.id);
    records.add('equipment number', key, saved.equipmentNumber);
    if (job) await seedEquipmentJobLink({ ...actor, equipment: saved, jobId: records.id('job', job) });
  }
  for (const { key, customer, equipment, job, status, urgency, ...facts } of CASES) {
    const saved = await seedServiceCase({
      ...actor,
      ...at(customer),
      ...facts,
      equipmentIds: [records.id('equipment', equipment)],
    });
    records.add('service_case', key, saved.id);
    records.add('case number', key, saved.caseNumber);
    if (job)
      await seedServiceCaseJobLink({
        ...actor,
        serviceCaseId: saved.id,
        jobId: records.id('job', job),
        status,
        urgency,
      });
  }
  const spare = await seedInstalledEquipment({
    ...actor,
    ...at('weg'),
    name: 'Ausdehnungsgefäß Heizkreis Nord',
    category: 'system_component',
    sourceNumber: 'HK-N-406',
    parentEquipmentId: records.id('equipment', 'pumpe'),
  });
  records.add('equipment', 'gefaess', spare.id);
  for (const [status, summary, resolutionNote] of [
    [
      'closed_without_visit',
      'Druckanzeige im Heizkreis Nord prüfen',
      'Der Hausmeister hat den Druck am Gerät abgelesen.',
    ],
    ['duplicate', 'Zweite Meldung zur Druckanzeige', 'Dieselbe Meldung liegt vom Hausmeister vor.'],
  ] as const) {
    const saved = await seedServiceCase({
      ...actor,
      ...at('weg'),
      summary,
      statement: summary,
      equipmentIds: [spare.id],
    });
    if (status === 'duplicate')
      await seed.admin
        .rpc('link_service_case_relation', {
          p_actor_id: seed.officeId,
          p_organization_id: seed.organizationId,
          p_service_case_id: saved.id,
          p_related_service_case_id: records.id('service_case', 'closed_without_visit'),
          p_relation_type: 'duplicate_of',
          p_expected_version: 1,
          p_reason: resolutionNote,
          p_idempotency_key: randomUUID(),
        })
        .throwOnError();
    await seed.admin
      .rpc('update_service_case', {
        p_organization_id: seed.organizationId,
        p_actor_id: seed.officeId,
        p_service_case_id: saved.id,
        p_expected_version: status === 'duplicate' ? 2 : 1,
        p_payload: {
          summary,
          status,
          urgency: 'normal',
          chargeContext: 'unknown',
          resolutionNote,
          equipmentIds: [spare.id],
          jobId: null,
          accessInstructions: null,
          triageNote: null,
        },
        p_reason: resolutionNote,
        p_idempotency_key: randomUUID(),
      })
      .throwOnError();
    records.add('service_case', status, saved.id);
  }
  const retired = await seedInstalledEquipment({
    ...actor,
    ...at('weg'),
    name: 'Alter Warmwasserspeicher',
    sourceNumber: 'WW-412',
  });
  const equipment = {
    p_actor_id: seed.officeId,
    p_organization_id: seed.organizationId,
    p_equipment_id: retired.id,
    p_reason: 'Beim Umbau ausgebaut.',
  };
  const { data: removed } = await seed.admin
    .rpc('transition_installed_equipment', {
      ...equipment,
      p_expected_version: retired.version,
      p_to_state: 'removed',
      p_effective_at: berlinInstant(seed.today, '00:00'),
      p_idempotency_key: randomUUID(),
    })
    .throwOnError();
  await seed.admin
    .rpc('set_installed_equipment_archived', {
      ...equipment,
      p_expected_version: removed.version,
      p_archived: true,
      p_idempotency_key: randomUUID(),
    })
    .throwOnError();
  await seedMaintenanceCoverage({
    ...actor,
    clientId: records.id('customer', 'vollmer'),
    siteId: null,
    reference: 'W-0091',
    validFrom: day(seed, -600),
    validUntil: day(seed, -45),
    operationalNote: 'Alle Entnahmestellen in der Praxis.',
  });
  await seedMaintenance(seed);
  await seed.admin
    .rpc('plan_on_call_shift', {
      p_organization_id: seed.organizationId,
      p_actor_id: seed.officeId,
      p_shift_id: randomUUID(),
      p_starts_at: berlinInstant(day(seed, 2), '08:00'),
      p_ends_at: berlinInstant(day(seed, 3), '08:00'),
      p_label: 'Bereitschaft für Heizungsstörungen',
      p_handover_note: 'Ersatzschlüssel im Büro abholen.',
      p_member_ids: [records.id('employee', 'tobias'), records.id('employee', 'kim')],
      p_confirm_overlap: false,
    })
    .throwOnError();
  const shift = { p_actor_id: seed.officeId, p_organization_id: seed.organizationId };
  const cancelled = randomUUID();
  await seed.admin
    .rpc('plan_on_call_shift', {
      ...shift,
      p_shift_id: cancelled,
      p_starts_at: berlinInstant(day(seed, 4), '08:00'),
      p_ends_at: berlinInstant(day(seed, 5), '08:00'),
      p_label: 'Zusätzliche Bereitschaft',
      p_handover_note: 'Nur bei Frost.',
      p_member_ids: [records.id('employee', 'kim')],
      p_confirm_overlap: false,
    })
    .throwOnError();
  const ended = await seedRunningOnCallShift({
    ...actor,
    memberUserId: records.id('user', 'tobias'),
    label: 'Übergabedienst',
    handoverNote: 'Schlüssel übergeben.',
  });
  for (const id of [cancelled, ended])
    await seed.admin
      .rpc('end_on_call_shift', { ...shift, p_shift_id: id, p_expected_version: 1 })
      .throwOnError();
  await seedRunningOnCallShift({
    ...actor,
    memberUserId: records.id('user', 'mehmet'),
    label: 'Notdienst',
    handoverNote:
      'Notdienstkoffer liegt im Bus 2. Bei der Wohnanlage Sonnenhang zuerst den Hausmeister anrufen.',
  });
}

/** Contracts with a plan that is due this week, overdue, ahead, and one whose visit is done. */
async function seedMaintenance(seed: CompanySeed): Promise<void> {
  const { records, today } = seed;
  const actor = { orgId: seed.organizationId, actorId: seed.officeId };
  const { versionId } = await seedPublishedWorkTemplate({
    ...actor,
    name: 'Jährliche Wartung Wärmeerzeuger',
    targetType: 'job',
    items: [
      { content: 'Anlage reinigen und Verschleißteile prüfen' },
      { content: 'Messwerte aufnehmen und in das Protokoll eintragen', itemKind: 'checklist' },
    ],
  });
  for (const { customer, equipment, reference, due, note, done } of [
    {
      customer: 'nowak',
      equipment: 'therme',
      reference: 'W-0219',
      due: 4,
      note: 'Termin immer vormittags.',
    },
    {
      customer: 'fischer',
      equipment: 'lueftung',
      reference: 'W-0187',
      due: -20,
      note: 'Filter bringen wir mit.',
    },
    {
      customer: 'weg',
      equipment: 'pumpe',
      reference: 'R-0044',
      due: 75,
      note: 'Aushang zwei Tage vorher.',
    },
    {
      customer: 'brandstetter',
      equipment: 'oelkessel',
      reference: 'W-0102',
      due: -16,
      note: 'Der Schlüssel zum Heizungsraum hängt im Büro.',
      done: 'oelheizung',
    },
  ]) {
    const site = { clientId: records.id('customer', customer), siteId: records.id('site', customer) };
    const coverage = await seedMaintenanceCoverage({
      ...actor,
      ...site,
      reference,
      validFrom: day(seed, -290),
      validUntil: day(seed, 440),
      operationalNote: note,
    });
    records.add('coverage number', customer, coverage.coverageNumber);
    const plan = await seedMaintenancePlan({
      ...actor,
      ...site,
      templateVersionId: versionId,
      equipmentIds: [records.id('equipment', equipment)],
      effectiveFromDate: day(seed, -60),
      firstDueDate: day(seed, due),
      intervalMonths: 12,
      businessDate: today,
      coverageId: coverage.id,
      instructions: note,
    });
    if (customer === 'weg')
      await seedMaintenanceVisitLink({ ...actor, planId: plan.id, jobId: records.id('job', 'pumpe') });
    if (!done) continue;
    const jobId = records.id('job', done);
    await seedMaintenanceVisitLink({ ...actor, planId: plan.id, jobId });
    await completeMaintenanceVisit({ ...actor, jobId, completedOn: day(seed, due) });
  }
  for (const [customer, equipment] of [
    ['wiesner', 'enthaertung'],
    ['sonnenhang', 'waermepumpe'],
  ] as const) {
    const plan = await seedMaintenancePlan({
      ...actor,
      clientId: records.id('customer', customer),
      siteId: records.id('site', customer),
      status: 'draft',
      templateVersionId: versionId,
      equipmentIds: [records.id('equipment', equipment)],
      effectiveFromDate: today,
      firstDueDate: day(seed, 90),
      intervalMonths: 12,
      businessDate: today,
    });
    if (customer === 'sonnenhang') continue;
    const target = {
      p_organization_id: seed.organizationId,
      p_actor_id: seed.officeId,
      p_maintenance_plan_id: plan.id,
      p_reason: 'Die Bäckerei lässt die Anlage vom Hersteller warten.',
    };
    const { data: ended } = await seed.admin
      .rpc('transition_maintenance_plan', {
        ...target,
        p_expected_version: 1,
        p_to_status: 'terminated',
        p_idempotency_key: randomUUID(),
      })
      .throwOnError();
    await seed.admin
      .rpc('set_maintenance_plan_archived', {
        ...target,
        p_expected_version: ended.version,
        p_archived: true,
        p_idempotency_key: randomUUID(),
      })
      .throwOnError();
  }
}
