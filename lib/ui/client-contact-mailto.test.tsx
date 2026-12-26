import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { ClientContactsCard } from '@/components/kunden/client-contacts-card';
import { buildClientMetadataFields } from '@/components/kunden/client-metadata-fields';
import { contactMailtoHref } from '@/lib/clients/contact-email';
import type { ClientContact } from '@/lib/clients/types';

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

/** The contacts card as the server sends it. */
function renderedCard(contact: ClientContact): string {
  return renderToStaticMarkup(
    <ClientContactsCard
      sites={[]}
      activeContacts={[contact]}
      inactiveContacts={[]}
      isAdminOrManager
      isPendingRow={() => false}
      onRequestContact={() => {}}
      isCheckingContact={() => false}
      onAddContact={() => {}}
      onEditContact={() => {}}
      onToggleContactActive={() => {}}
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
    expect(renderedCard(contactWith(email))).toContain(email.replaceAll('&', '&amp;'));
  });
});

test("the server's HTML shows a customer's and a contact's number and e-mail without a link past the check", () => {
  const fields = buildClientMetadataFields(
    {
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
    },
    null,
    { requestContact: () => {}, isCheckingContact: () => false },
  );
  const html =
    renderedCard(contactWith('petra.pohl@example.de', '030 555 0100')) +
    renderToStaticMarkup(fields.map(({ label, value }) => <div key={label}>{value}</div>));
  for (const text of ['petra.pohl@example.de', '030 555 0100', 'familie@example.de', '030 555 0199'])
    expect(html).toContain(text);
  expect(html).not.toMatch(/tel:|mailto:/);
});
