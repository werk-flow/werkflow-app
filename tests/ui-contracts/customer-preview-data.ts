import type { CustomerPreview } from '@/lib/clients/preview-read';
import type { Job } from '@/lib/jobs/types';

// The work of a customer, and what the customer list shows beside one: records without a browser module.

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
    clientId: workRecord.clientId,
    sourceType: null,
    sourceId: null,
    sourceLabel: null,
    sourceHref: null,
    title: 'Angebot besprechen',
    note: null,
    ownerUserId: 'contract-admin',
    ownerName: 'Anna Büro',
    ownerIsActiveManager: true,
    dueAt: '2026-12-10T15:00:00.000Z',
    status: 'open',
    resolutionNote: null,
    createdBy: 'contract-admin',
    createdAt: '',
    updatedBy: 'contract-admin',
    updatedAt: '',
    completedBy: null,
    completedAt: null,
    cancelledBy: null,
    cancelledAt: null,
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
      visit: { date: '2026-12-10', startAt: '2026-12-10T06:30:00.000Z', endAt: '2026-12-10T14:15:00.000Z' },
    },
    { record: workJob('2', 'Speicher entkalken', { status: 'geparkt' }), visit: null },
  ],
  workTotal: 7,
  hasFinishedWork: true,
};
