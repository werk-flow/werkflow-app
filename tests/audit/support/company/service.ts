import { seedRunningOnCallShift } from '../../../golden/support/db/on-call';
import {
  seedEquipmentJobLink,
  seedInstalledEquipment,
  seedMaintenanceCoverage,
  seedMaintenancePlan,
  seedServiceCase,
  seedServiceCaseJobLink,
} from '../../../golden/support/db/service';
import { seedPublishedWorkTemplate } from '../../../golden/support/db/work';
import { day, type CompanySeed } from './records';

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
    category: 'system_component',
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
> & { key: string; customer: string; equipment: string; job?: string };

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
  for (const { key, customer, equipment, job, ...facts } of CASES) {
    const saved = await seedServiceCase({
      ...actor,
      ...at(customer),
      ...facts,
      equipmentIds: [records.id('equipment', equipment)],
    });
    records.add('case number', key, saved.caseNumber);
    if (job)
      await seedServiceCaseJobLink({ ...actor, serviceCaseId: saved.id, jobId: records.id('job', job) });
  }
  await seedMaintenance(seed);
  await seedRunningOnCallShift({
    ...actor,
    memberUserId: records.id('user', 'mehmet'),
    label: 'Wochenbereitschaft',
    handoverNote:
      'Notdienstkoffer liegt im Bus 2. Bei der Wohnanlage Sonnenhang zuerst den Hausmeister anrufen.',
  });
}

/** One contract with a plan that is due this week, one that is overdue and one that lies ahead. */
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
  for (const { customer, equipment, reference, due, note } of [
    {
      customer: 'nowak',
      equipment: 'therme',
      reference: 'Wartungsvertrag Doppelhaushälfte',
      due: 4,
      note: 'Termin immer vormittags.',
    },
    {
      customer: 'fischer',
      equipment: 'lueftung',
      reference: 'Wartungsvertrag Lüftung Werkstatthalle und Verkaufsraum',
      due: -20,
      note: 'Filter bringen wir mit.',
    },
    {
      customer: 'weg',
      equipment: 'pumpe',
      reference: 'Rahmenwartung Heizungskeller Parkstraße',
      due: 75,
      note: 'Aushang zwei Tage vorher.',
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
    await seedMaintenancePlan({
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
  }
}
