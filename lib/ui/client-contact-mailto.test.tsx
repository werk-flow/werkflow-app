import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { ClientContactsSection } from '@/components/kunden/client-contacts-section';
import { ClientSitesSection } from '@/components/kunden/client-sites-section';
import { CustomerTimelineSection } from '@/components/kunden/customer-timeline-section';
import { buildClientMetadataFields } from '@/components/kunden/client-metadata-fields';
import { clientQuickActions } from '@/components/kunden/client-record-tools';
import type { ContactRequestHandler } from '@/components/kunden/contact-link';
import { RecordButton } from '@/components/shared/record-actions';
import { contactMailtoHref } from '@/lib/clients/contact-email';
import type { ClientContact, ClientSite } from '@/lib/clients/types';
import type { TimelineItem } from '@/lib/customer-relationships/types';
import type { Client } from '@/lib/jobs/types';

const createdAt = '2026-10-01T08:00:00.000Z';

function contactWith(email: string, phone: string | null = null): ClientContact {
  return {
    id: 'contact-1',
    organizationId: 'organization-1',
    clientId: 'client-1',
    name: 'Petra Pohl',
    role: null,
    email,
    phone,
    notes: null,
    siteId: null,
    siteRole: null,
    isPrimary: true,
    isActive: true,
    createdBy: null,
    createdAt,
    updatedAt: createdAt,
  };
}

const customer: Client = {
  id: 'client-1',
  organizationId: 'organization-1',
  name: 'Familie Pohl',
  clientType: 'privat',
  customerNumber: null,
  invoiceEmail: null,
  invoiceDelivery: 'email',
  email: 'familie@example.de',
  phone: '030 555 0199',
  address: null,
  notes: null,
  createdAt,
  updatedAt: createdAt,
};

/** The contacts as the server sends them. */
function renderedContacts(contact: ClientContact): string {
  return renderToStaticMarkup(
    <ClientContactsSection
      sites={[]}
      activeContacts={[contact]}
      inactiveContacts={[]}
      doNotContact={null}
      refresh={{ failed: false, retry: () => {}, isPending: false }}
      error={null}
      isPendingRow={() => false}
      onRequestContact={() => {}}
      isCheckingContact={() => false}
      onAddContact={() => {}}
      onEditContact={() => {}}
      onRestoreContact={() => {}}
    />,
  );
}

describe('a contact mail link opens only for one address, and addresses exactly that one', () => {
  test.each(['petra.pohl@example.de', 'max+service@example.de'])(
    'stored address %p is the one recipient',
    (email) => {
      const url = new URL(contactMailtoHref(email) ?? '');
      expect(url.protocol).toBe('mailto:');
      expect(url.search).toBe('');
      expect(decodeURIComponent(url.pathname)).toBe(email);
    },
  );

  test('a plain address stays readable in the link', () => {
    expect(contactMailtoHref('petra.pohl@example.de')).toBe('mailto:petra.pohl@example.de');
  });

  test.each([
    'erste@example.de, zweite@example.de',
    'name@example.de?x',
    'name@example.de&x',
    'name@example.de#x',
    'name@example.de%0A',
    'kein Postfach',
  ])('stored text %p that is not one address shows as text without a mail link', (email) => {
    expect(contactMailtoHref(email)).toBeNull();
    expect(renderedContacts(contactWith(email))).toContain(email.replaceAll('&', '&amp;'));
  });
});

test("the server's HTML shows a customer's and a contact's number and e-mail without a link past the check", () => {
  const fields = buildClientMetadataFields(customer, null, {
    requestContact: () => {},
    isCheckingContact: () => false,
  });
  const html =
    renderedContacts(contactWith('petra.pohl@example.de', '030 555 0100')) +
    renderToStaticMarkup(fields.map(({ label, value }) => <div key={label}>{value}</div>));
  for (const text of ['petra.pohl@example.de', '030 555 0100', 'familie@example.de', '030 555 0199'])
    expect(html).toContain(text);
  expect(html).not.toMatch(/tel:|mailto:/);
});

test.each([
  ['030 555 0100', 'Hauptkontakt Petra Pohl anrufen', 'contact-1', 'Petra Pohl', 'tel:0305550100'],
  // No single number to dial, so the call goes to the customer, and so does the check.
  ['030 555 0100 / 0171 2345678', 'Familie Pohl anrufen', null, 'Familie Pohl', 'tel:0305550199'],
  [null, 'Familie Pohl anrufen', null, 'Familie Pohl', 'tel:0305550199'],
])(
  'with the main contact at %p „Anrufen“ is named %p and checks the one it dials',
  (phone, name, contactId, contactName, href) => {
    const requests: Parameters<ContactRequestHandler>[0][] = [];
    const [call] = clientQuickActions(
      customer,
      { contacts: [contactWith('petra.pohl@example.de', phone)], sites: [], isPendingRow: () => false },
      { requestContact: (request) => requests.push(request), isCheckingContact: () => false },
    );
    if (!call) throw new Error('no „Anrufen“');
    expect(renderToStaticMarkup(<RecordButton item={call} place="quick" />)).toContain(
      `aria-label="${name}"`,
    );
    call.onClick?.();
    expect(requests).toEqual([{ contactId, contactName, channel: 'phone', href }]);
  },
);

test('a main contact still being saved cannot be called, and its number waits for the check beside it', () => {
  const contact = contactWith('petra.pohl@example.de', '030 555 0100');
  const guard = { requestContact: () => {}, isCheckingContact: () => false };
  const isPendingRow = (id: string) => id === contact.id;
  const call = (contacts: ClientContact[]) =>
    clientQuickActions(customer, { contacts, sites: [], isPendingRow }, guard)[0];
  expect(call([contact])).toMatchObject({ disabled: true });
  // Archived in this frame: the call goes to the customer at once.
  expect(call([])).toMatchObject({ disabled: false, accessibleName: 'Familie Pohl anrufen' });
});

const site: ClientSite = {
  id: 'site-1',
  organizationId: 'organization-1',
  clientId: 'client-1',
  name: 'Heizungskeller',
  street: null,
  postalCode: null,
  city: null,
  sourceNumber: null,
  accessNotes: null,
  notes: null,
  primaryContactId: null,
  isPrimary: true,
  isActive: true,
  createdBy: null,
  createdAt,
  updatedAt: createdAt,
};

test("a site contact's number shows its check where it was pressed", () => {
  const contact = { ...contactWith('petra.pohl@example.de', '030 555 0100'), siteId: site.id };
  const html = renderToStaticMarkup(
    <ClientSitesSection
      clientId="client-1"
      clientAddress={null}
      roles={[]}
      contacts={[contact]}
      activeSites={[site]}
      inactiveSites={[]}
      equipment={[]}
      equipmentLoadFailed={false}
      stale={false}
      error={null}
      isPendingRow={() => false}
      onRequestContact={() => {}}
      isCheckingContact={(id) => id === contact.id}
      onOpenRoles={() => {}}
      onAddSite={() => {}}
      onAdoptAddress={() => {}}
      onEditSite={() => {}}
      onRestoreSite={() => {}}
    />,
  );
  expect(html).toContain('aria-label="Kontaktvorgaben werden geprüft"');
});

test('each history entry carries its moment for a program', () => {
  const entry: TimelineItem = {
    stableKey: 'customer-1',
    kind: 'customer_created',
    category: 'internal',
    sourceId: 'client-1',
    occurredAt: '2026-10-01T08:00:00.000Z',
    actorId: null,
    actorName: null,
    reference: 'Familie Pohl',
    detail: null,
    sourceHref: null,
    sourceAvailable: false,
    currentStateOnly: false,
    metadata: {},
  };
  const html = renderToStaticMarkup(
    <CustomerTimelineSection
      visibleTimeline={[entry]}
      timelineFilter="all"
      olderTimelineCursor={null}
      isPending={false}
      onTimelineFilterChange={() => {}}
      onLoadOlder={() => {}}
      onFollowUp={() => {}}
    />,
  );
  expect(html.match(/<time[^>]*>/g)?.map((tag) => /datetime="([^"]+)"/i.exec(tag)?.[1])).toEqual([
    entry.occurredAt,
  ]);
});
