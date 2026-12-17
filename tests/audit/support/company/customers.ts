import { randomUUID } from 'node:crypto';
import type { SeedCustomerContact, SeedCustomerSite } from '../../../golden/support/db/customers';
import { berlinInstant, day, workday, type CompanySeed } from './records';

type Customer = {
  key: string;
  name: string;
  clientType?: 'privat' | 'gewerblich';
  address: string;
  email?: string;
  notes?: string;
  /** The first contact and the first site are the main ones. */
  contacts: readonly [SeedCustomerContact, ...SeedCustomerContact[]];
  sites: readonly [SeedCustomerSite, ...SeedCustomerSite[]];
};

const CUSTOMERS: readonly Customer[] = [
  {
    key: 'sonnenhang',
    name: 'Wohnungsbaugenossenschaft Sonnenhang eG',
    clientType: 'gewerblich',
    address: 'Am Sonnenhang 1, 51065 Köln',
    email: 'technik@wbg-sonnenhang.example',
    notes:
      'Rahmenvertrag bis Jahresende. Rechnungen bitte je Haus getrennt, die Bestellnummer steht auf jedem Abruf.',
    contacts: [
      {
        name: 'Beate Overmann',
        role: 'Technische Leitung',
        phone: '0221 4710120',
        email: 'b.overmann@wbg-sonnenhang.example',
      },
      { name: 'Siegfried Pütz', role: 'Hausmeister', phone: '0171 3920031' },
    ],
    sites: [
      {
        name: 'Wohnanlage Sonnenhang, Haus 3 bis 7',
        street: 'Am Sonnenhang 3–7',
        postalCode: '51065',
        city: 'Köln',
        primaryContactName: 'Siegfried Pütz',
        accessNotes: 'Schlüssel für die Heizzentrale beim Hausmeister, montags bis freitags ab 7 Uhr.',
      },
      {
        name: 'Verwaltungsgebäude',
        street: 'Am Sonnenhang 1',
        postalCode: '51065',
        city: 'Köln',
        primaryContactName: 'Beate Overmann',
      },
    ],
  },
  {
    key: 'hartmann',
    name: 'Familie Hartmann-Lindner',
    address: 'Ahornweg 14, 51069 Köln',
    email: 'hartmann-lindner@beispiel.example',
    contacts: [
      { name: 'Susanne Hartmann-Lindner', phone: '0221 4710144' },
      { name: 'Oliver Lindner', phone: '0171 3920044' },
    ],
    sites: [
      {
        name: 'Einfamilienhaus',
        street: 'Ahornweg 14',
        postalCode: '51069',
        city: 'Köln',
        primaryContactName: 'Susanne Hartmann-Lindner',
        accessNotes: 'Hund im Garten, bitte klingeln.',
      },
    ],
  },
  {
    key: 'wiesner',
    name: 'Bäckerei & Konditorei Wiesner GmbH',
    clientType: 'gewerblich',
    address: 'Marktstraße 211, 51063 Köln',
    email: 'buero@baeckerei-wiesner.example',
    contacts: [{ name: 'Claudia Wiesner', role: 'Geschäftsführung', phone: '0221 4710211' }],
    sites: [
      {
        name: 'Backstube',
        street: 'Marktstraße 211',
        postalCode: '51063',
        city: 'Köln',
        primaryContactName: 'Claudia Wiesner',
        accessNotes: 'Anlieferung über den Hof, ab 11 Uhr ist die Backstube frei.',
      },
      { name: 'Filiale am Markt', street: 'Marktplatz 2', postalCode: '51063', city: 'Köln' },
    ],
  },
  {
    key: 'kita',
    name: 'Kindertagesstätte Siebenschläferwiese e. V.',
    clientType: 'gewerblich',
    address: 'Wiesenweg 5, 51067 Köln',
    contacts: [{ name: 'Yasemin Aksoy', role: 'Leitung', phone: '0221 4710305' }],
    sites: [
      {
        name: 'Gruppenräume Erdgeschoss',
        street: 'Wiesenweg 5',
        postalCode: '51067',
        city: 'Köln',
      },
    ],
  },
  {
    key: 'vollmer',
    name: 'Praxis Dr. med. Annegret Vollmer',
    clientType: 'gewerblich',
    address: 'Lindenplatz 28, 50674 Köln',
    contacts: [
      { name: 'Dr. Annegret Vollmer', role: 'Praxisinhaberin', phone: '0221 4710428' },
      { name: 'Nicole Baumeister', role: 'Praxismanagement', phone: '0221 4710429' },
    ],
    sites: [
      {
        name: 'Praxisräume 2. OG',
        street: 'Lindenplatz 28',
        postalCode: '50674',
        city: 'Köln',
        primaryContactName: 'Nicole Baumeister',
      },
    ],
  },
  {
    key: 'brandstetter',
    name: 'Jakob Brandstetter',
    address: 'Alte Gasse 7, 51143 Köln',
    contacts: [{ name: 'Jakob Brandstetter', phone: '0221 4710507' }],
    sites: [
      {
        name: 'Altbau mit Werkstatt',
        street: 'Alte Gasse 7',
        postalCode: '51143',
        city: 'Köln',
      },
    ],
  },
  {
    key: 'fischer',
    name: 'Autohaus Reinhold Fischer GmbH & Co. KG',
    clientType: 'gewerblich',
    address: 'Industriestraße 60, 51145 Köln',
    contacts: [
      { name: 'Reinhold Fischer', role: 'Geschäftsführung', phone: '0221 4710660' },
      { name: 'Sandra Möller', role: 'Werkstattleitung', phone: '0221 4710661' },
    ],
    sites: [
      {
        name: 'Werkstatthalle',
        street: 'Industriestraße 60',
        postalCode: '51145',
        city: 'Köln',
        primaryContactName: 'Sandra Möller',
      },
    ],
  },
  {
    key: 'weg',
    name: 'Wohnungseigentümergemeinschaft Parkstraße 412–418, vertreten durch die Hausverwaltung Rheinblick GmbH',
    clientType: 'gewerblich',
    address: 'Uferstraße 3, 50996 Köln',
    contacts: [{ name: 'Thorsten Kessler', role: 'Objektbetreuung', phone: '0221 4710703' }],
    sites: [
      {
        name: 'Parkstraße 412–418, Heizungskeller im Haus 414',
        street: 'Parkstraße 414',
        postalCode: '51067',
        city: 'Köln',
        primaryContactName: 'Thorsten Kessler',
      },
    ],
  },
  {
    key: 'nowak',
    name: 'Familie Nowak',
    address: 'Drosselweg 21, 51069 Köln',
    contacts: [{ name: 'Marta Nowak', phone: '0171 3920082' }],
    sites: [
      {
        name: 'Doppelhaushälfte',
        street: 'Drosselweg 21',
        postalCode: '51069',
        city: 'Köln',
      },
    ],
  },
];

/** The customers with their people and places, and the reminders the office keeps for them. */
export async function seedCustomers(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, officeId, records } = seed;
  for (const [index, customer] of CUSTOMERS.entries()) await addCustomer(seed, customer, index);
  for (const reminder of [
    {
      customer: 'sonnenhang',
      title: 'Terminplan für die Strangsperrungen in Haus 4 und 5 abstimmen',
      note: 'Die Mieterinnen und Mieter brauchen den Aushang eine Woche vorher.',
      due: berlinInstant(day(seed, 0), '16:00'),
    },
    {
      customer: 'vollmer',
      title: 'Nachfragen, ob die Trinkwasserprobe ausgewertet ist',
      note: null,
      due: berlinInstant(day(seed, -2), '10:00'),
    },
    {
      customer: 'weg',
      title: 'Freigabe der Hausverwaltung für die neue Umwälzpumpe einholen',
      note: null,
      due: berlinInstant(workday(seed, 3), '09:00'),
    },
  ])
    await admin
      .rpc('create_client_follow_up', {
        p_organization_id: organizationId,
        p_client_id: records.id('customer', reminder.customer),
        p_title: reminder.title,
        p_note: reminder.note ?? '',
        p_owner_user_id: officeId,
        p_due_at: reminder.due,
        p_source_type: 'site',
        p_source_id: records.id('site', reminder.customer),
        p_actor_id: officeId,
      })
      .throwOnError();
}

async function addCustomer(seed: CompanySeed, customer: Customer, index: number): Promise<void> {
  const { admin, organizationId, officeId, records } = seed;
  const clientId = records.add('customer', customer.key, randomUUID());
  // Every record is as old as the customer, so the history does not say that all began today.
  const since = berlinInstant(day(seed, -700 + index * 70), '09:20');
  const added = {
    organization_id: organizationId,
    client_id: clientId,
    created_by: officeId,
    created_at: since,
    updated_at: since,
  };
  await admin
    .from('clients')
    .insert({
      id: clientId,
      organization_id: organizationId,
      name: customer.name,
      client_type: customer.clientType ?? 'privat',
      address: customer.address,
      customer_number: `KD-${10_012 + index * 7}`,
      phone: customer.contacts[0].phone ?? null,
      email: customer.email ?? null,
      notes: customer.notes ?? null,
      created_at: since,
    })
    .throwOnError();
  const contacts = customer.contacts.map((contact, position) => ({
    ...added,
    id: position === 0 ? records.add('contact', customer.key, randomUUID()) : randomUUID(),
    name: contact.name,
    role: contact.role ?? null,
    phone: contact.phone ?? null,
    email: contact.email ?? null,
    is_primary: position === 0,
  }));
  await admin.from('client_contacts').insert(contacts).throwOnError();
  await admin
    .from('client_sites')
    .insert(
      customer.sites.map((site, position) => ({
        ...added,
        id: position === 0 ? records.add('site', customer.key, randomUUID()) : randomUUID(),
        name: site.name,
        street: site.street ?? null,
        postal_code: site.postalCode ?? null,
        city: site.city ?? null,
        access_notes: site.accessNotes ?? null,
        primary_contact_id: contacts.find((contact) => contact.name === site.primaryContactName)?.id ?? null,
        is_primary: position === 0,
      })),
    )
    .throwOnError();
}
