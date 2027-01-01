import { expect, test } from 'bun:test';
import { reversalFailure, setOffReversal } from './reversal-copy';
import type { InvoiceReversals } from './reversal-read';
import { reopeningStep } from './write-refusals';

test('only a confirmed failure says that nothing was taken back', () => {
  const failed = 'WerkFlow konnte die Verrechnung nicht zurücknehmen. Versuche es erneut.';
  const open =
    'Es ist unklar, ob die Verrechnung zurückgenommen wurde. Versuche es mit denselben Angaben erneut.';
  for (const code of ['save_failed', 'unexpected_error']) {
    expect(reversalFailure('setOff', code, false)).toBe(failed);
    // A later failure says nothing about the attempt whose answer was lost.
    expect(reversalFailure('setOff', code, true)).toBe(open);
  }
  expect(reversalFailure('setOff', 'unconfirmed', true)).toBe(open);
});

test('the way to reopen names the blocking entry, and only a step the page offers', () => {
  const recorded = { id: 'a', recorded_at: '', recorded_by_name: null };
  const received = {
    ...recorded,
    amount_cents: 1,
    expected_credit_id: 'e',
    expected_at: '',
    expected_reason: '',
    supplier_invoice_id: 'i',
    invoice_number: null,
    credit_note_id: 'n',
    credit_note_number: null,
    reversal: null,
  };
  const undone = { ...received, reversal: { ...recorded, reason: '' } };
  type Code = NonNullable<InvoiceReversals['reopen_blocker']>['code'];
  const step = (code: Code | null, rows: (typeof received | typeof undone)[], offered = true) =>
    reopeningStep(
      { reopen_blocker: code && { code }, order_links: [], assignments: rows },
      { takeBack: offered, giveUp: offered, setOff: offered },
    );
  expect(step(null, [])).toBeNull();
  expect(step('credit_still_expected', [undone, received])).toContain('die Zuordnung der Gutschrift zurück');
  expect(step('credit_still_expected', [undone])).toContain('„Nicht mehr erwarten“');
  expect(step('credit_still_expected', [received], false)).toBeNull();
  expect(step('credit_still_expected', [], false)).toBeNull();
  expect(step('supplier_invoice_set_off', [], false)).toBeNull();
});

test('a set-off between two invoices names the same credit from both sides', () => {
  const row = {
    id: 'a',
    amount_cents: 476,
    recorded_at: '',
    recorded_by_name: null,
    other_document_id: 'b',
    other_document_kind: 'invoice',
    reverses_id: null,
    reason: null,
  } as const;
  const fromInvoice = setOffReversal({ ...row, other_document_number: 'RE-NEG' }, 'RE-714', 71400);
  const fromCredit = setOffReversal({ ...row, other_document_number: 'RE-714' }, 'RE-NEG', -47600);
  expect(fromInvoice.description).toContain('Rechnung RE-714 und Gutschrift RE-NEG');
  expect(fromCredit.description).toBe(fromInvoice.description);
});
