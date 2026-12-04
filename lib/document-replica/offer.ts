import { formatEuroCents } from '@/lib/document-rendering/format';
import { writePdf } from '@/lib/document-structure/pdf-writer';
import { REPLICA_COMPANY, type ReplicaAddress } from './addresses';
import {
  A4_PORTRAIT,
  cellsRow,
  createPageFlow,
  rightAligned,
  textRow,
  type FlowRow,
  type PageFlow,
} from './page-flow';
import type { Random } from './random';

// A „Kostenvoranschlag“ in the layout of the old software's offer print: a
// header grid and „Blatt n von m“ on every page, positions grouped in Titel
// with a „Summe Titel“, an Übertrag across page breaks, a recap page, the
// payment terms, and Anzahlung tiers with Skonto the customer ticks when
// signing. Texts and prices are invented.

type PricedPosition = {
  kind: 'priced';
  number: string;
  /** Hundredths: 850 is 8,50. */
  quantityHundredths: number;
  unit: string;
  lines: readonly string[];
  /** A set's parts, printed with quantities and no price. */
  parts: readonly string[];
  unitPriceCents: number;
  totalCents: number;
};

type OfferPosition = PricedPosition | { kind: 'text'; lines: readonly string[] };

type OfferTitle = { number: string; name: string; positions: readonly OfferPosition[]; sumCents: number };

export type ReplicaOffer = {
  offerNumber: string;
  projectNumber: string;
  customerNumber: string;
  clerk: string;
  date: string;
  validUntil: string;
  titles: readonly OfferTitle[];
  netCents: number;
  vatBasisPoints: number;
  vatCents: number;
  grossCents: number;
  depositDueDays: number;
  depositTiers: readonly { depositPercent: number; skontoPercent: number }[];
};

type PositionTemplate = {
  unit: string;
  lines: readonly string[];
  parts: readonly string[];
  quantity: readonly [number, number];
  price: readonly [number, number];
};

const labour = (task: string): PositionTemplate => ({
  unit: 'Std',
  lines: [`Arbeitslohn Monteur für ${task},`, 'inkl. Kleinmaterial, Befestigungen und', 'Abdichtungen'],
  parts: [],
  quantity: [400, 1600],
  price: [6200, 7400],
});

const item = (
  unit: string,
  lines: readonly string[],
  quantity: readonly [number, number],
  price: readonly [number, number],
  parts: readonly string[] = [],
): PositionTemplate => ({ unit, lines, quantity, price, parts });

const TITLES: readonly { name: string; intro?: string; positions: readonly PositionTemplate[] }[] = [
  {
    name: 'Demontage',
    positions: [
      item(
        'psch',
        ['Demontage der vorhandenen Sanitärobjekte', 'samt Zu- und Abläufen und fachgerechte', 'Entsorgung'],
        [100, 100],
        [28000, 52000],
      ),
      item('psch', ['Container stellen und abfahren,', 'inkl. Deponiegebühren'], [100, 100], [32000, 45000]),
      labour('die Demontage'),
    ],
  },
  {
    name: 'Rohrinstallation',
    positions: [
      item(
        'm',
        [
          'Mehrschichtverbundrohr 16 mm liefern und',
          'montieren, inkl. Formteile, Befestigung',
          'und Isolierung nach GEG',
        ],
        [1200, 4500],
        [1890, 2650],
      ),
      item(
        'm',
        [
          'Mehrschichtverbundrohr 20 mm liefern und',
          'montieren, inkl. Formteile, Befestigung',
          'und Isolierung nach GEG',
        ],
        [800, 2500],
        [2390, 3150],
      ),
      item(
        'm',
        ['Abwasserrohr HT DN 50 liefern und', 'montieren, inkl. Formteile'],
        [600, 1800],
        [1450, 2100],
      ),
      labour('die Rohrinstallation'),
    ],
  },
  {
    name: 'Lieferung und Montage der Sanitärobjekte:',
    intro: 'Bei den angebotenen Objekten handelt es sich um Beispielprodukte.',
    positions: [
      item(
        'Stk',
        ['Waschtischanlage komplett, bestehend aus:'],
        [100, 200],
        [48000, 79000],
        ['1 Stk Waschtisch 60 cm', '1 Stk Einhebelmischer', '1 Stk Röhrensiphon'],
      ),
      item(
        'Stk',
        ['Wand-WC spülrandlos mit Vorwandelement', 'und Betätigungsplatte'],
        [100, 100],
        [61000, 98000],
      ),
      item(
        'Stk',
        ['Duschanlage bodengleich, bestehend aus:'],
        [100, 100],
        [89000, 140000],
        ['1 Stk Duschrinne 80 cm', '1 Stk Thermostat-Brausegarnitur', '1 Stk Duschabtrennung Glas'],
      ),
      labour('die Montage der Sanitärobjekte'),
    ],
  },
  {
    name: 'Fliesenarbeiten',
    positions: [
      item(
        'm²',
        ['Wandfliesen 30 x 60 cm liefern und', 'verlegen, inkl. Kleber und Fugen'],
        [1450, 3200],
        [7800, 11500],
      ),
      item(
        'm²',
        ['Bodenfliesen 60 x 60 cm liefern und', 'verlegen, inkl. Abdichtung'],
        [450, 1200],
        [8900, 12500],
      ),
    ],
  },
  {
    name: 'Heizung',
    positions: [
      item(
        'Stk',
        ['Badheizkörper 600 x 1200 mm liefern', 'und montieren, inkl. Anschlussgarnitur'],
        [100, 100],
        [42000, 68000],
      ),
      labour('den Heizkörperanschluss'),
    ],
  },
  {
    name: 'Inbetriebnahme',
    positions: [labour('Inbetriebnahme und Einweisung')],
  },
];

const amount = (cents: number) => formatEuroCents(cents).replace(/ €$/, '');
const roundTo = (value: number, step: number) => Math.round(value / step) * step;

export function replicaOffer(random: Random, customer: ReplicaAddress): ReplicaOffer {
  let next = 1;
  const titles = TITLES.map((title, titleIndex): OfferTitle => {
    const positions: OfferPosition[] =
      title.intro === undefined ? [] : [{ kind: 'text', lines: [title.intro] }];
    for (const template of title.positions) {
      const quantityHundredths = roundTo(random.integer(...template.quantity), 50);
      const unitPriceCents = roundTo(random.integer(...template.price), 10);
      positions.push({
        kind: 'priced',
        number: String(next).padStart(3, '0'),
        quantityHundredths,
        unit: template.unit,
        lines: template.lines,
        parts: template.parts,
        unitPriceCents,
        totalCents: Math.round((quantityHundredths * unitPriceCents) / 100),
      });
      next += 1;
    }
    const sumCents = positions.reduce(
      (sum, position) => sum + (position.kind === 'priced' ? position.totalCents : 0),
      0,
    );
    return { number: String(titleIndex + 1).padStart(2, '0'), name: title.name, positions, sumCents };
  });
  const netCents = titles.reduce((sum, title) => sum + title.sumCents, 0);
  const vatBasisPoints = 1900;
  const vatCents = Math.round((netCents * vatBasisPoints) / 10000);
  return {
    offerNumber: `K${random.integer(260001, 269999)}`,
    projectNumber: `P${random.integer(260001, 269999)}`,
    customerNumber: customer.number,
    clerk: 'Erika Musterfrau',
    date: '03.12.2026',
    validUntil: '31.01.2027',
    titles,
    netCents,
    vatBasisPoints,
    vatCents,
    grossCents: netCents + vatCents,
    depositDueDays: 7,
    depositTiers: [
      { depositPercent: 30, skontoPercent: 1 },
      { depositPercent: 50, skontoPercent: 2 },
      { depositPercent: 80, skontoPercent: 3 },
      { depositPercent: 100, skontoPercent: 4 },
    ],
  };
}

const SIZE = 9;
const priceColumns = (unitPrice: string, total: string) => [
  rightAligned(495, unitPrice, SIZE),
  rightAligned(565, total, SIZE),
];

function gridRows(offer: ReplicaOffer): FlowRow[] {
  const labels = ['Belegart', 'Belegnummer', 'Projekt', 'Kunden-Nr.', 'Bearbeiter', 'Datum'];
  const { offerNumber, projectNumber, customerNumber, clerk, date } = offer;
  const values = ['KV', offerNumber, projectNumber, customerNumber, clerk, date];
  const xs = [60, 120, 195, 270, 340, 500];
  return [
    { size: 8, cells: labels.map((label, index) => [xs[index] ?? 0, label] as const) },
    { size: SIZE, advance: 30, cells: values.map((value, index) => [xs[index] ?? 0, value] as const) },
    {
      size: SIZE,
      advance: 18,
      cells: [
        [60, 'Position'],
        [100, 'Menge Bezeichnung'],
        rightAligned(495, 'EP €'),
        rightAligned(565, 'Gesamt €'),
      ],
    },
  ];
}

function positionRows(position: OfferPosition): FlowRow[] {
  if (position.kind === 'text') return position.lines.map((line) => textRow(100, line));
  const quantity = `${amount(position.quantityHundredths)} ${position.unit}`;
  const [first = '', ...rest] = position.lines;
  const price = priceColumns(amount(position.unitPriceCents), amount(position.totalCents));
  const description = [...rest, ...position.parts.map((part) => `   ${part}`)];
  const lastIndex = description.length - 1;
  return [
    { cells: [[60, position.number], [100, `${quantity}  ${first}`], ...(lastIndex < 0 ? price : [])] },
    ...description.map((line, index) => ({
      cells: [[100, line] as const, ...(index === lastIndex ? price : [])],
    })),
    { cells: [], advance: 6 },
  ];
}

function coverRows(offer: ReplicaOffer, customer: ReplicaAddress): FlowRow[] {
  return [
    textRow(60, `${REPLICA_COMPANY.name} · ${REPLICA_COMPANY.street} · ${REPLICA_COMPANY.city}`, 7),
    cellsRow([60, customer.salutation], [330, 'Vielen Dank für Ihre Anfrage. Gern']),
    cellsRow([60, customer.name1], [330, 'senden wir Ihnen unser Angebot.']),
    textRow(60, customer.street),
    { cells: [[60, `${customer.postalCode} ${customer.city}`]], advance: 40 },
    { cells: [[60, 'Kostenvoranschlag']], size: 16, advance: 28 },
    ...gridRows(offer),
    textRow(60, customer.letterSalutation || 'Sehr geehrte Damen und Herren,'),
    textRow(60, 'wir gliedern dieses Angebot in Titel, damit die Kosten je Gewerk erkennbar sind.'),
    textRow(60, 'Folgende Kosten und Leistungen sind enthalten:'),
    ...offer.titles.map((title) => textRow(70, `- ${title.name.replace(/:$/, '')}`)),
    textRow(60, 'Folgende Leistungen sind nicht Gegenstand dieses Angebots:'),
    textRow(70, '- Maler- und Elektroarbeiten'),
    textRow(70, '- Entsorgung von Schadstoffen'),
    textRow(60, `Das Angebot behält bis ${offer.validUntil} seine Gültigkeit.`),
    textRow(60, `Unsere AGB liegen bei und stehen unter ${REPLICA_COMPANY.website}/agb bereit.`),
  ];
}

function closingPages(offer: ReplicaOffer, flow: PageFlow): void {
  flow.newPage();
  flow.block([
    textRow(60, 'Gesamt - Zusammenstellung'),
    ...offer.titles.map((title) =>
      cellsRow([60, `Titel ${title.number}`], [110, title.name], rightAligned(565, amount(title.sumCents))),
    ),
    cellsRow([60, 'Nettobetrag'], rightAligned(565, amount(offer.netCents))),
    cellsRow([60, '+19,0 % Mehrwertsteuer'], rightAligned(565, amount(offer.vatCents))),
    cellsRow([60, 'Gesamtbetrag'], rightAligned(565, amount(offer.grossCents))),
  ]);
  flow.newPage();
  flow.block([
    textRow(60, 'Bei Auftragserteilung wird eine Anzahlung fällig. Diese ist innerhalb von'),
    textRow(
      60,
      `${offer.depositDueDays} Tagen nach Rechnungsstellung zahlbar und wird vom Gesamtbetrag abgezogen.`,
    ),
    textRow(60, 'Der Restbetrag wird mit der Abnahme fällig. Bei größeren Leistungen stellen'),
    textRow(60, 'wir Abschlagsrechnungen.'),
    textRow(
      60,
      'Eine Auftragserteilung erfolgt ausschließlich über die unterschriebene Auftragsbestätigung.',
    ),
    { cells: [], advance: 20 },
    textRow(60, 'Mit freundlichen Grüßen'),
    textRow(60, offer.clerk),
    textRow(60, REPLICA_COMPANY.name),
  ]);
  flow.newPage();
  flow.block([
    textRow(60, 'Für die Anzahlung stehen Ihnen folgende Varianten zur Verfügung:'),
    ...offer.depositTiers.map((tier) =>
      textRow(
        60,
        `${tier.depositPercent} % der Auftragssumme als Anzahlung: ${tier.skontoPercent} % Skonto   [ ]`,
      ),
    ),
    textRow(60, 'Bitte kreuzen Sie die von Ihnen gewählte Variante an.'),
    textRow(60, 'Werden nur einzelne Titel beauftragt, entfallen die übrigen Positionen.'),
    textRow(60, 'Nach Eingang des unterschriebenen Angebots senden wir Ihnen die Anzahlungsrechnung.'),
    textRow(60, 'Bitte nehmen Sie vor Eingang dieser Rechnung keine Überweisung vor.'),
    { cells: [], advance: 40 },
    textRow(60, '------------------------------------------------------------'),
    textRow(60, 'Ort, Datum, Unterschrift'),
  ]);
}

export function offerPdf(offer: ReplicaOffer, customer: ReplicaAddress): Buffer {
  // The running sum of the Titel being printed; null between Titel.
  let carry: number | null = null;
  const carryRow = (cents: number) => cellsRow([330, 'Übertrag'], rightAligned(565, amount(cents)));
  const flow = createPageFlow({
    ...A4_PORTRAIT,
    top: 50,
    bottom: 780,
    pageHeader: () => gridRows(offer),
    onBreak: () =>
      carry === null ? { footer: [], header: [] } : { footer: [carryRow(carry)], header: [carryRow(carry)] },
  });
  flow.block(coverRows(offer, customer));
  flow.newPage();
  for (const title of offer.titles) {
    flow.block([{ ...cellsRow([60, `Titel ${title.number}`], [110, title.name]), advance: 16 }]);
    let running = 0;
    for (const position of title.positions) {
      carry = running;
      flow.block(positionRows(position));
      if (position.kind === 'priced') running += position.totalCents;
    }
    carry = null;
    const sum = rightAligned(565, amount(title.sumCents));
    flow.block([{ ...cellsRow([60, `Summe Titel ${title.number}`], [160, title.name], sum), advance: 24 }]);
  }
  closingPages(offer, flow);
  return writePdf(
    flow.finish((page, count) => [
      { x: 60, y: page === 1 ? 196 : 78, size: 8, text: `Blatt: ${page} von ${count}` },
    ]),
  );
}
