import type { Random } from './random';

// The made-up address list of a made-up SHK company. It mixes customers,
// suppliers and employees in one list, as old SHK software prints it, and
// carries the cases an importer must handle: relations written into the
// remark as „#<Nummer>“, sites only as „Objekt:“ and „Wohnung:“ notes, a
// renumbered customer, warnings, a supplier number that equals a customer
// number, and employee rows with a private address and bank data that must
// never be imported. Every name, street, number and account is invented.

type AddressType = 'Kunde' | 'Lieferant' | 'Mitarbeiter';

type Salutation = 'Herrn' | 'Frau' | 'Firma' | 'Familie' | 'Hausverwaltung';

type RelationKind = 'Vermieter' | 'Mieter' | 'Eigentümer';

export type ReplicaAddress = {
  /** The first column's 5-digit number, under an invented label. */
  addressNumber: string;
  group: string;
  number: string;
  type: AddressType;
  salutation: Salutation;
  name1: string;
  name2: string;
  street: string;
  postalCode: string;
  city: string;
  phone: string;
  fax: string;
  email: string;
  vatKey: string;
  accountHolder: string;
  iban: string;
  bic: string;
  clerk: string;
  createdAt: string;
  paymentTerm: string;
  discount: string;
  letterSalutation: string;
  /** Free text; lines are separated by `\n`. */
  remark: string;
  flags: readonly [string, string, string, string];
  website: string;
  /** What an importer should make of the row. */
  expected: {
    importAs: 'customer' | 'supplier' | 'never';
    relations: readonly { kind: RelationKind; number: string }[];
    siteNotes: readonly string[];
    renumberedTo: string | null;
    warning: string | null;
  };
};

export const REPLICA_COMPANY = {
  name: 'Haustechnik Sonnenberg GmbH',
  street: 'Lindenweg 12',
  city: '12345 Musterstadt',
  phone: '0123 456789-0',
  email: 'info@sonnenberg-haustechnik.example',
  website: 'www.sonnenberg-haustechnik.example',
} as const;

export const REPLICA_WORKERS = ['Jonas Beispiel', 'Paul Platzhalter', 'Lena Vorlage'] as const;

const SURNAMES = [
  'Mustermann',
  'Musterfrau',
  'Beispiel',
  'Exempel',
  'Platzhalter',
  'Vorlage',
  'Fiktiv',
] as const;
const FIRST_NAMES = ['Max', 'Erika', 'Jonas', 'Lena', 'Paul', 'Mia', 'Felix', 'Hanna', 'Lukas'] as const;
const STREETS = ['Birkenallee', 'Ahornweg', 'Eichenring', 'Beispielgasse', 'Am Musterpark'] as const;
const PLACES = [
  ['12345', 'Musterstadt'],
  ['12346', 'Musterstadt'],
  ['54321', 'Beispielhausen'],
  ['54322', 'Beispieldorf'],
] as const;
const COMPANY_KINDS = ['Bäckerei', 'Autohaus', 'Praxis', 'Gaststätte'] as const;
const PAYMENT_TERMS = ['Z14', 'Z30', 'Z8S2', 'SOFORT'] as const;
const CLERKS = ['emusterfrau', 'mmustermann'] as const;

type Draft = Omit<ReplicaAddress, 'addressNumber' | 'group' | 'number' | 'expected'> & {
  number?: string;
  expected?: Partial<ReplicaAddress['expected']>;
};

const UMLAUTS: Readonly<Record<string, string>> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };

/** `Bäckerei Exempel KG` → `baeckerei-exempel.example`: ASCII only, under the reserved `.example`. */
function domainOf(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/[äöüß]/g, (letter) => UMLAUTS[letter] ?? '')
    .split(/[^a-z]+/)
    .filter((word) => word !== '' && !['gmbh', 'kg', 'ag'].includes(word));
  return `${words.slice(0, 2).join('-')}.example`;
}

function person(
  random: Random,
  salutation: 'Herrn' | 'Frau' | 'Familie',
  name?: { firstName: string; surname: string },
): Draft {
  const surname = name?.surname ?? random.pick(SURNAMES);
  const firstName = name?.firstName ?? random.pick(FIRST_NAMES);
  const [postalCode, city] = random.pick(PLACES);
  const local = [firstName, surname]
    .filter((part) => part !== '')
    .join('.')
    .toLowerCase();
  return {
    type: 'Kunde',
    salutation,
    name1: salutation === 'Familie' ? surname : `${surname}, ${firstName}`,
    name2: '',
    street: `${random.pick(STREETS)} ${random.integer(1, 60)}`,
    postalCode,
    city,
    phone: random.chance(0.8) ? `0123 ${random.integer(100000, 999999)}` : '',
    fax: '',
    email: random.chance(0.6) ? `${local}@privat.example` : '',
    vatKey: '1',
    accountHolder: '',
    iban: '',
    bic: '',
    clerk: random.pick(CLERKS),
    createdAt: `${String(random.integer(1, 28)).padStart(2, '0')}.${String(random.integer(1, 12)).padStart(2, '0')}.${random.integer(2009, 2026)} ${String(random.integer(7, 17)).padStart(2, '0')}:${String(random.integer(0, 59)).padStart(2, '0')}`,
    paymentTerm: random.pick(PAYMENT_TERMS),
    discount: '0,00',
    letterSalutation:
      salutation === 'Frau'
        ? `Sehr geehrte Frau ${surname},`
        : salutation === 'Herrn'
          ? `Sehr geehrter Herr ${surname},`
          : `Sehr geehrte Familie ${surname},`,
    remark: '',
    flags: ['', '', '', ''],
    website: '',
  };
}

function company(random: Random, name: string, salutation: 'Firma' | 'Hausverwaltung' = 'Firma'): Draft {
  return {
    ...person(random, 'Herrn'),
    salutation,
    name1: name,
    name2: `z. Hd. ${random.pick(FIRST_NAMES)} ${random.pick(SURNAMES)}`,
    fax: `0123 ${random.integer(100000, 999999)}-9`,
    email: `buero@${domainOf(name)}`,
    letterSalutation: 'Sehr geehrte Damen und Herren,',
    website: random.chance(0.5) ? `www.${domainOf(name)}` : '',
  };
}

function employee(random: Random, name: string, index: number): Draft {
  const [firstName = '', surname = ''] = name.split(' ');
  return {
    ...person(random, 'Herrn'),
    type: 'Mitarbeiter',
    number: String(4001 + index),
    name1: `${surname}, ${firstName}`,
    accountHolder: name,
    iban: `DE00 1234 5678 0000 ${String(4001 + index)} 00`,
    bic: 'MUSTDEXXXXX',
    letterSalutation: '',
    expected: { importAs: 'never' },
  };
}

const customerNumber = (index: number) => String(10001 + index);

/** The fixed cases first, then random customers up to `rows` in total. */
export function replicaAddresses(random: Random, rows: number): ReplicaAddress[] {
  const landlord = customerNumber(0);
  const owner = customerNumber(3);
  const drafts: Draft[] = [
    {
      ...person(random, 'Herrn', { firstName: 'Max', surname: 'Mustermann' }),
      remark: 'Objekt: Birkenallee 3, 54321 Beispielhausen\nObjekt: Ahornweg 8, 54321 Beispielhausen',
      expected: {
        siteNotes: ['Birkenallee 3, 54321 Beispielhausen', 'Ahornweg 8, 54321 Beispielhausen'],
      },
    },
    {
      ...person(random, 'Frau', { firstName: 'Erika', surname: 'Musterfrau' }),
      street: 'Birkenallee 3',
      postalCode: '54321',
      city: 'Beispielhausen',
      remark: `Vermieter Mustermann #${landlord}\nWohnung: Birkenallee 3, 2. OG links\nTherme: Brennwert 24 kW, Baujahr 2014`,
      expected: {
        relations: [{ kind: 'Vermieter', number: landlord }],
        siteNotes: ['Birkenallee 3, 2. OG links'],
      },
    },
    {
      ...company(random, 'Muster Immobilienverwaltung GmbH', 'Hausverwaltung'),
      remark: `Eigentümer Familie Beispiel #${owner}\nRechnung an: rechnung@muster-verwaltung.example`,
      expected: { relations: [{ kind: 'Eigentümer', number: owner }] },
    },
    person(random, 'Familie', { firstName: '', surname: 'Beispiel' }),
    {
      ...company(random, 'Bäckerei Exempel KG'),
      discount: '5,00',
      remark: '2 % Skonto bei Zahlung in 8 Tagen\nKontakt über Herrn Exempel',
    },
    {
      ...person(random, 'Herrn'),
      remark: 'neue Kundennummer 100231',
      expected: { renumberedTo: '100231' },
    },
    {
      ...person(random, 'Frau'),
      remark: 'keine Aufträge mehr ohne Vorkasse',
      expected: { warning: 'keine Aufträge mehr ohne Vorkasse' },
    },
    {
      ...company(random, 'Rohrgroßhandel Muster GmbH'),
      type: 'Lieferant',
      number: customerNumber(2),
      expected: { importAs: 'supplier' },
    },
    ...REPLICA_WORKERS.slice(0, 2).map((name, index) => employee(random, name, index)),
  ];
  while (drafts.length < rows)
    drafts.push(
      random.chance(0.2)
        ? company(random, `${random.pick(COMPANY_KINDS)} ${random.pick(SURNAMES)}`)
        : person(random, random.pick(['Herrn', 'Frau', 'Familie'])),
    );
  let customers = 0;
  return drafts.map((draft, index) => {
    const { expected, number, ...fields } = draft;
    const ownNumber = number ?? (draft.type === 'Kunde' ? customerNumber(customers) : String(70001 + index));
    if (draft.type === 'Kunde' && number === undefined) customers += 1;
    return {
      ...fields,
      addressNumber: String(20001 + index),
      group: draft.type === 'Kunde' ? '1' : draft.type === 'Lieferant' ? '2' : '9',
      number: ownNumber,
      flags: random.chance(0.1) ? ['ja', '', '', ''] : fields.flags,
      expected: {
        importAs: draft.type === 'Lieferant' ? 'supplier' : 'customer',
        relations: [],
        siteNotes: [],
        renumberedTo: null,
        warning: null,
        ...expected,
      },
    };
  });
}
