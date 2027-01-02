import type { CustomerPreview } from '@/lib/clients/preview-read';
import type { InvoicePreview } from '@/lib/invoices/preview-read';
import type { Job } from '@/lib/jobs/types';

// What the customer and the invoice list show beside a row: records without a browser module.

export const workRecord = {
  organizationId: '10000000-0000-4000-8000-000000000001',
  clientId: '10000000-0000-4000-8000-000000000003',
  description: null,
  executionVersion: 0,
  siteId: null,
  contactId: null,
  createdBy: 'contract-admin',
  createdAt: '',
  updatedAt: '',
};
export const workJob = (id: string, title: string, values: Partial<Job> = {}): Job => ({
  ...workRecord,
  id,
  title,
  projectId: null,
  jobNumber: `AUF-${id}`,
  status: 'nicht_bearbeitet',
  executionState: 'not_started',
  priority: 'mittel',
  plannedDate: null,
  plannedTime: null,
  estimatedDurationMinutes: null,
  plannedWorkingMinutes: null,
  actualCompletionDate: null,
  location: null,
  ...values,
});

/** A customer with a contact, an open follow-up and one job somebody comes for. */
export const CUSTOMER_PREVIEW: CustomerPreview = {
  doNotContact: 'Erst im Büro fragen',
  nextFollowUp: {
    id: 'contract-follow-up',
    title: 'Angebot besprechen',
    note: 'Frau Pohl möchte zwei Varianten sehen.',
    ownerName: 'Anna Büro',
    ownerIsActiveManager: true,
    dueAt: '2026-12-10T15:00:00.000Z',
    status: 'open',
  },
  contacts: [
    {
      contact: {
        id: 'contract-contact',
        organizationId: workRecord.organizationId,
        clientId: workRecord.clientId,
        name: 'Petra Pohl',
        role: 'Hausmeisterin',
        email: null,
        phone: '0561 5550142',
        notes: null,
        siteId: null,
        siteRole: null,
        isPrimary: true,
        isActive: true,
        createdBy: null,
        createdAt: '',
        updatedAt: '',
      },
      site: null,
    },
  ],
  contactTotal: 1,
  work: [
    {
      record: workJob('1', 'Pumpe tauschen'),
      visit: {
        date: '2026-12-10',
        endDate: '2026-12-10',
        startAt: '2026-12-10T06:30:00.000Z',
        endAt: '2026-12-10T14:15:00.000Z',
      },
    },
    { record: workJob('2', 'Speicher entkalken', { status: 'geparkt' }), visit: null },
  ],
  workTotal: 7,
  hasFinishedWork: true,
};

/** An issued invoice for a job, with more positions than the preview shows. */
export const INVOICE_PREVIEW: InvoicePreview = {
  recipientName: 'Hausverwaltung Lindenhof GmbH',
  grossCents: -11_662,
  issueDate: '2037-11-20',
  serviceStart: '2037-11-16',
  serviceEnd: '2037-11-18',
  work: { kind: 'job', label: 'Auftrag AUF-2037-041 · Heizkreis spülen', href: '/auftraege/AUF-2037-041' },
  positions: [
    { name: 'Monteurstunde', quantity: '3.5', unit: 'hour', netCents: 25_900 },
    {
      name: 'Heizungswasser aufbereiten und Anlage entlüften',
      quantity: '1',
      unit: 'flat_rate',
      netCents: 14_950,
    },
  ],
  positionTotal: 9,
};
