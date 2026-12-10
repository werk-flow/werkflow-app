import { EMPTY_COMPANY_PROFILE_DETAILS } from '@/lib/company-profile/profile';
import type { InvoiceDetail } from '@/lib/invoices/types';

export const invoiceId = '98200000-0000-4000-8000-000000000001';
export const originalId = '98200000-0000-4000-8000-000000000101';

export function issuedDeliveryInvoice(): InvoiceDetail & Record<string, unknown> {
  return {
    id: invoiceId,
    invoiceNumber: 'RE-2037-001',
    status: 'ausgestellt',
    version: 3,
    serviceStart: '2037-11-02',
    serviceEnd: '2037-11-02',
    paymentDueDays: 14,
    discountDays: null,
    discountBasisPoints: null,
    orderReference: '',
    buyerReference: '',
    openingText: '',
    closingText: '',
    lineNetCents: 10800,
    taxCents: 2052,
    grossCents: 12852,
    issueDate: '2037-11-20',
    issueSnapshot: {
      organizationName: 'Haustechnik Sonnenberg',
      profile: { ...EMPTY_COMPANY_PROFILE_DETAILS, companyName: 'Haustechnik Sonnenberg GmbH' },
      files: { logo: null, stationery_first: null, stationery_following: null },
      buyer: {
        name: 'Hausverwaltung Lindenhof GmbH',
        address: { lines: ['Hofweg 1'], postalCode: '10117', city: 'Berlin', countryCode: 'DE' },
      },
    },
    original: { documentId: originalId, filed: true },
    cancels: null,
    cancellationReason: null,
    chain: [
      {
        id: invoiceId,
        invoiceNumber: 'RE-2037-001',
        status: 'ausgestellt',
        kind: 'rechnung',
        issueDate: '2037-11-20',
      },
    ],
    client: { id: '97200000-0000-4000-8000-000000000001', name: 'Hausverwaltung Lindenhof GmbH' },
    recipient: {
      id: '97200000-0000-4000-8000-000000000001',
      name: 'Hausverwaltung Lindenhof GmbH',
      address: null,
    },
    work: null,
    lines: [],
    lineSources: [],
    kind: 'rechnung',
    instalments: [],
    instalmentCount: 0,
    deductions: [],
    nonDeductible: [],
    nonDeductibleCount: 0,
    deductibleCount: 0,
    deductible: [],
    prepaymentSkontoRemoved: false,
    prepaymentSkonto: null,
    allowances: [],
  };
}
