import { formatEuroCents } from '@/lib/document-rendering/format';
import { writePdf } from '@/lib/document-structure/pdf-writer';
import { REPLICA_COMPANY, type ReplicaAddress } from './addresses';
import { A4_PORTRAIT, cellsRow, createPageFlow, textRow, type FlowRow } from './page-flow';
import type { Random } from './random';

// A short-form maintenance contract: the parties, the Anlage with its
// interval and device, an annual fee net plus VAT with measurements billed
// per visit, a term that renews itself unless cancelled before it ends, and
// an annex listing the services and exclusions. The wording is invented.

export type ReplicaContract = {
  customerNumber: string;
  siteAddress: string;
  interval: 'jährlich';
  device: { kind: string; typeCode: string; builtYear: number };
  annualFeeNetCents: number;
  vatPercent: number;
  measurementBilledPerVisit: true;
  startsOnSignature: true;
  renewalYears: number;
  noticeWeeks: number;
  signedOn: string;
};

export function replicaContract(
  random: Random,
  customer: ReplicaAddress,
  siteAddress: string,
): ReplicaContract {
  return {
    customerNumber: customer.number,
    siteAddress,
    interval: 'jährlich',
    device: {
      kind: random.pick(['Gas-Brennwertkessel', 'Öl-Brennwertkessel', 'Wärmepumpe']),
      typeCode: `${random.integer(10000, 99999)}BW`,
      builtYear: random.integer(2008, 2024),
    },
    annualFeeNetCents: random.integer(150, 420) * 100,
    vatPercent: 19,
    measurementBilledPerVisit: true,
    startsOnSignature: true,
    renewalYears: 2,
    noticeWeeks: random.pick([4, 6, 12]),
    signedOn: '15.11.2026',
  };
}

const COMPANY_BLOCK: readonly FlowRow[] = [
  textRow(60, REPLICA_COMPANY.name),
  textRow(60, REPLICA_COMPANY.street),
  textRow(60, REPLICA_COMPANY.city),
];

const ANNEX: readonly string[] = [
  'Anlage zum Wartungsvertrag',
  'Der Wartungsvertrag schließt folgende Leistungen ein:',
  '- Sichtprüfung der Anlage vor und während des Betriebs',
  '- Reinigung des Brenners, des Wärmetauschers und der Abgaswege',
  '- Einstellung und Messung der Anlage nach Herstellervorgaben',
  '- Prüfung der Sicherheitseinrichtungen',
  'Störung der Anlage:',
  'Bei Störungen zwischen den Wartungen kommen wir nach Absprache und berechnen den Einsatz gesondert.',
  'Nicht enthalten sind Ersatzteile, die Beseitigung von Störungen sowie Leistungen,',
  'deren Ursache der Auftragnehmer nicht zu vertreten hat.',
];

function partyRows(contract: ReplicaContract, customer: ReplicaAddress): FlowRow[] {
  return [
    ...COMPANY_BLOCK,
    textRow(60, `Telefon: ${REPLICA_COMPANY.phone}`),
    textRow(60, REPLICA_COMPANY.email),
    { cells: [], advance: 20 },
    {
      cells: [
        [60, 'Wartungsvertrag'],
        [230, 'für Heizungsanlage'],
      ],
      size: 16,
      advance: 30,
    },
    textRow(60, 'zwischen'),
    ...COMPANY_BLOCK,
    textRow(60, '- nachstehend Auftragnehmer (Fachbetrieb) genannt -'),
    textRow(60, 'und'),
    textRow(60, customer.name1),
    textRow(60, customer.street),
    textRow(60, `${customer.postalCode} ${customer.city}`),
    textRow(60, '- nachstehend Auftraggeber genannt -'),
    textRow(60, `Anlagenstandort: ${contract.siteAddress}`),
    textRow(60, 'wird folgender Vertrag geschlossen:'),
    { cells: [], advance: 12 },
    textRow(60, '1.  Beschreibung der Anlage'),
    cellsRow([60, 'Wartung:'], [160, contract.interval]),
    cellsRow([60, 'Gerät:'], [160, `${contract.device.kind} ${contract.device.typeCode}`]),
    cellsRow([60, 'Baujahr:'], [160, String(contract.device.builtYear)]),
  ];
}

function termRows(contract: ReplicaContract, customer: ReplicaAddress): FlowRow[] {
  return [
    textRow(60, '2.  Vergütung'),
    textRow(
      60,
      `Die Kosten für die jährliche Wartung betragen ${formatEuroCents(contract.annualFeeNetCents)} netto zzgl.`,
    ),
    textRow(60, `der gesetzlichen Mehrwertsteuer in Höhe von ${contract.vatPercent} %.`),
    textRow(60, 'Bei jeder Wartung ist eine Abgasmessung durchzuführen, die gesondert in Rechnung'),
    textRow(60, 'gestellt wird. Es gilt die jeweils aktuelle Preisliste.'),
    textRow(60, 'Die Wartungspauschale wird nach erbrachter Leistung berechnet.'),
    { cells: [], advance: 12 },
    textRow(60, '3.  Leistungen, Laufzeit und Kündigung'),
    textRow(60, 'Für den Wartungsvertrag gelten die in der Anlage genannten Leistungen und Bedingungen.'),
    textRow(60, 'Der Vertrag beginnt mit der Unterschrift beider Seiten und verlängert sich jeweils um'),
    textRow(
      60,
      `${contract.renewalYears} Jahre, wenn er nicht ${contract.noticeWeeks} Wochen vor Ablauf von einer Seite gekündigt wird.`,
    ),
    { cells: [], advance: 30 },
    cellsRow(
      [60, `Musterstadt, den ${contract.signedOn}`],
      [330, `${customer.city}, den ${contract.signedOn}`],
    ),
    cellsRow([60, '- Auftragnehmer -'], [330, '- Auftraggeber -']),
  ];
}

export function contractPdf(contract: ReplicaContract, customer: ReplicaAddress): Buffer {
  const flow = createPageFlow({ ...A4_PORTRAIT, top: 50, bottom: 780 });
  flow.block(partyRows(contract, customer));
  flow.newPage();
  flow.block(termRows(contract, customer));
  flow.newPage();
  flow.block(ANNEX.map((line, index) => textRow(60, line, index === 0 ? 14 : 9)));
  return writePdf(
    flow.finish((page, count) => [{ x: 480, y: 810, size: 8, text: `Seite ${page} von ${count}` }]),
  );
}
