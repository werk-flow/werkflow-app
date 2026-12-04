import { writePdf } from '@/lib/document-structure/pdf-writer';
import { REPLICA_COMPANY, REPLICA_WORKERS, type ReplicaAddress } from './addresses';
import { A4_PORTRAIT, cellsRow, createPageFlow, textRow } from './page-flow';
import type { Random } from './random';

// A paper job sheet („Arbeitsauftrag“): one signed page that records the
// task, several days of several workers' hours, the material, a CO
// measurement, tick boxes for a flat price and a new appointment, and the
// customer's and the worker's signature. Today it is the time record,
// material record and visit proof in one.

type JobSheetEntry = { day: string; hours: string; worker: string; activity: string; material: string };

export type ReplicaJobSheet = {
  customerNumber: string;
  siteAddress: string;
  task: string;
  duration: string;
  entries: readonly JobSheetEntry[];
  coMeasurementPpm: number;
  flatPrice: boolean;
  newAppointment: boolean;
};

const ACTIVITIES = [
  ['Heizkörper getauscht', '1 Stk Heizkörper 600 x 1000'],
  ['Thermostatventile ersetzt', '3 Stk Thermostatkopf'],
  ['Anlage entlüftet und befüllt', '20 l Heizungswasser'],
  ['Druckprobe durchgeführt', ''],
] as const;

export function replicaJobSheet(random: Random, customer: ReplicaAddress): ReplicaJobSheet {
  const days = random.integer(2, 3);
  const entries = Array.from({ length: days }, (_, dayIndex) =>
    REPLICA_WORKERS.slice(0, dayIndex === 0 ? 2 : 1).map((worker): JobSheetEntry => {
      const [activity, material] = random.pick(ACTIVITIES);
      return {
        day: `0${dayIndex + 1}.12.`,
        hours: `${random.integer(2, 8)},${random.pick(['0', '5'])}`,
        worker,
        activity,
        material,
      };
    }),
  ).flat();
  return {
    customerNumber: customer.number,
    siteAddress: `${customer.street}, ${customer.postalCode} ${customer.city}`,
    task: 'Heizkörper im Bad tauschen, Anlage prüfen',
    duration: `${days} Tage`,
    entries,
    coMeasurementPpm: random.integer(5, 60),
    flatPrice: random.chance(0.5),
    newAppointment: random.chance(0.5),
  };
}

const tick = (checked: boolean) => (checked ? '[x]' : '[ ]');

export function jobSheetPdf(sheet: ReplicaJobSheet, customer: ReplicaAddress): Buffer {
  const flow = createPageFlow({ ...A4_PORTRAIT, top: 50, bottom: 800 });
  const columns = [50, 100, 140, 250, 420] as const;
  const tableRow = (cells: readonly string[]) => ({
    cells: cells.map((text, index) => [columns[index] ?? 0, text] as const),
  });
  flow.block([
    cellsRow([50, `tel. ${REPLICA_COMPANY.phone}`], [330, REPLICA_COMPANY.name]),
    { cells: [[330, `${REPLICA_COMPANY.street}, ${REPLICA_COMPANY.city}`]], advance: 30 },
    {
      cells: [
        [50, 'Arbeitsauftrag'],
        [330, `Kd.-Nr. ${sheet.customerNumber}`],
      ],
      size: 16,
      advance: 26,
    },
    textRow(50, `Kunde: ${customer.name1}`),
    textRow(50, `Baustelle: ${sheet.siteAddress}`),
    textRow(50, `Auftrag: ${sheet.task}`),
    {
      cells: [
        [50, 'Dauer'],
        [100, sheet.duration],
      ],
      advance: 24,
    },
    tableRow(['Tag', 'Std.', 'Monteur', 'Tätigkeit', 'Material']),
    ...sheet.entries.map((entry) =>
      tableRow([entry.day, entry.hours, entry.worker, entry.activity, entry.material]),
    ),
    { cells: [], advance: 16 },
    textRow(50, `Am: ${sheet.entries[0]?.day ?? ''}2026`),
    textRow(50, `CO-Messung: ${sheet.coMeasurementPpm} ppm`),
    cellsRow([50, `${tick(sheet.flatPrice)} Pauschale`], [200, `${tick(sheet.newAppointment)} Neuer Termin`]),
    textRow(50, 'In der Arbeitszeit sind Anfahrt, Rüstzeit und Pausen enthalten.'),
    { cells: [], advance: 40 },
    cellsRow([50, 'Datum'], [180, 'Unterschrift Kunde'], [380, 'Unterschrift Monteur']),
  ]);
  return writePdf(flow.finish());
}
