import type { ResolvedBillingVersion } from '@/lib/billing-parties/resolve';
import type { BillingWorkKind, WorkBillingParties } from '@/lib/billing-parties/types';
import { answerReads, unexpectedRead } from './background-read-boundaries';

const weg = {
  id: 'contract-client-weg',
  name: 'WEG Lindenstraße 5',
  address: 'Lindenstraße 5, 10115 Berlin',
};
// The Auftraggeber receives the invoice until the office chooses another recipient.
export const initialParties: ResolvedBillingVersion = {
  version: 1,
  source: 'auftraggeber',
  setAt: '2026-11-12T08:00:00Z',
  auftraggeber: weg,
  recipient: weg,
};

let caseBillingReads = 0;
function readCaseBillingContract() {
  if (++caseBillingReads === 1) return { success: false, error: 'background_read_failed' };
  const site = { id: 'contract-site', name: 'Werk', street: null, city: null, postalCode: null };
  return {
    success: true,
    parties: { hasClient: true, versions: [initialParties], site, accessContacts: [] },
  };
}

// The billing parties dialog's Server Action and its Einsatzort read in the
// contract fixture: a job's save from version 1 finds that another save landed
// first, as set_work_billing_parties refuses it; any other save succeeds.
// Every save the dialog sends is counted with its recipient, so a contract can
// prove a press sent none or which recipient it sent. The Einsatzort records
// the Hausverwaltung Lindenhof as its Rechnungsempfänger.
declare global {
  interface Window {
    uiContractBillingSaves: number;
    uiContractBillingRecipients: string[];
    /** What the read answers in the fixture of a whole page. */
    uiContractBillingParties?: WorkBillingParties;
  }
}

window.uiContractBillingSaves = 0;
window.uiContractBillingRecipients = [];

export async function setWorkBillingParties(input: {
  kind: BillingWorkKind;
  expectedVersion: number;
  recipientClientId: string;
}): Promise<{ success: true } | { success: false; error: string }> {
  window.uiContractBillingSaves += 1;
  window.uiContractBillingRecipients.push(input.recipientClientId);
  return input.kind === 'job' && input.expectedVersion === 1
    ? { success: false, error: 'parties_changed' }
    : { success: true };
}

async function readSiteBillingRecipientContract(): Promise<{
  success: true;
  recipient: { id: string; name: string };
}> {
  return {
    success: true,
    recipient: { id: 'contract-client-lindenhof', name: 'Hausverwaltung Lindenhof GmbH' },
  };
}

answerReads({
  'work-billing-parties': (input) => {
    const parties = window.uiContractBillingParties;
    if (parties) return { success: true, parties };
    return window.uiContractFixture === 'billing-parties'
      ? readCaseBillingContract()
      : unexpectedRead('work-billing-parties', input);
  },
  'site-billing-recipient': () => readSiteBillingRecipientContract(),
});
