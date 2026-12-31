import { holdWrite } from './held-write-boundary';
import { answerReads } from './background-read-boundaries';
export async function saveAccounting(input: { version: number }) {
  const refusal = await holdWrite('mapping', input);
  return refusal ? { success: false, error: refusal } : { success: true, version: input.version + 1 };
}

declare global {
  interface Window {
    failCustomerSearch?: boolean;
    holdNumberRead?: boolean;
    releaseNumberRead?: () => void;
    otherOfficeNumber?: string;
  }
}
let savedNumber = '10007';
export async function customerSearch(input: unknown) {
  if (window.holdNumberRead) {
    window.holdNumberRead = false;
    await new Promise<void>((resolve) => {
      window.releaseNumberRead = resolve;
    });
  }
  if (window.failCustomerSearch) return { success: false, error: 'load_failed' };
  const search =
    input && typeof input === 'object' && 'search' in input ? String(input.search).toLowerCase() : '';
  const rows = [
    { name: 'Gasthaus Am Hafen', number: savedNumber, documents: savedNumber === '10007' ? 4 : 0 },
    { name: 'Hafenkontor Nord GmbH', number: '10031', documents: 1 },
    { name: 'Segelclub Hafenblick', number: window.otherOfficeNumber ?? null, documents: 0 },
    ...Array.from({ length: 21 }, (_, i) => ({
      name: 'Sonnenbogen GmbH',
      number: null,
      documents: 0,
      customer_number: 'S-' + (i + 1),
    })),
    ...[1, 2].map(() => ({ name: 'Seeblick GmbH', number: null, documents: 0, ambiguous: true })),
    { name: 'Nordwind GmbH', number: null, documents: 0, customer_number: 'K-25' },
    { name: 'Nordwind GmbH', number: null, documents: 0, address: 'Wiesenweg 12' },
  ]
    .map(({ number, ...customer }, index) => ({
      ...customer,
      client_id: String(index),
      account: number
        ? {
            account_number: number,
            version: 2,
            holder_kind: 'company',
            name: null,
            first_name: null,
            street: null,
            address_addition: null,
            postal_code: null,
            city: null,
            country_code: null,
            vat_id: null,
          }
        : null,
    }))
    .filter(
      (row) =>
        search &&
        (row.name.toLowerCase().includes(search) ||
          row.account?.account_number.includes(search) ||
          ('customer_number' in row && row.customer_number.toLowerCase() === search)),
    );
  return {
    success: true,
    numbered_count: window.accountingState === 'empty' ? 0 : window.otherOfficeNumber ? 185 : 184,
    total: rows.length,
    rows: rows.slice(0, 20),
  };
}
export async function saveCustomerNumber(input: { number: string }) {
  const refusal = await holdWrite('number', input);
  if (refusal) return { success: false, error: refusal, owner: 'Hafenkontor Nord GmbH' };
  savedNumber = input.number;
  return { success: true };
}

export async function recordAccountingAnswer(input: {
  state: 'handed_over' | 'accepted' | 'rejected';
  reason?: string;
}) {
  const refusal = await holdWrite(input.state, input);
  if (refusal) return { success: false, error: refusal };
  if (input.reason) window.handoverReason = input.reason;
  window.handoverView = input.state;
  if (!window.deferHandoverRefresh) window.dispatchEvent(new Event('ui-contract:route-refresh'));
  return { success: true };
}

answerReads({
  'accounting-customers': (input) => customerSearch(input),
});
