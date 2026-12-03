// The billing parties dialog's Server Action and its Einsatzort read in the
// contract fixture: a save from version 1 finds that another save landed
// first, as set_work_billing_parties refuses it; any other save succeeds.
// Every save the dialog sends is counted with its recipient, so a contract can
// prove a press sent none or which recipient it sent. The Einsatzort records
// the Hausverwaltung Lindenhof as its Rechnungsempfänger.
declare global {
  interface Window {
    uiContractBillingSaves: number;
    uiContractBillingRecipients: string[];
  }
}

window.uiContractBillingSaves = 0;
window.uiContractBillingRecipients = [];

export async function setWorkBillingParties(input: {
  expectedVersion: number;
  recipientClientId: string;
}): Promise<{ success: true } | { success: false; error: string }> {
  window.uiContractBillingSaves += 1;
  window.uiContractBillingRecipients.push(input.recipientClientId);
  return input.expectedVersion === 1 ? { success: false, error: 'parties_changed' } : { success: true };
}

export async function readSiteBillingRecipientContract(): Promise<{
  success: true;
  recipient: { id: string; name: string };
}> {
  return {
    success: true,
    recipient: { id: 'contract-client-lindenhof', name: 'Hausverwaltung Lindenhof GmbH' },
  };
}
