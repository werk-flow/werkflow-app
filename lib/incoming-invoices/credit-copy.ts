import { formatEuroCents as euro, formatTaxRate } from '@/lib/document-rendering/format';
import { currentComparison, describeComparison } from './comparison-findings';
import type { SupplierInvoiceComparison } from './comparison-read';
import type { NoteMatches } from './credit-reads';
import { invoiceRefusalText } from './write-refusals';

const absent = 'Die erwartete Gutschrift ist nicht mehr offen oder nicht verfügbar. Lade die Rechnung neu.';
const notApproved = 'Der Beleg ist nicht freigegeben. Prüfe zuerst den Beleg.';
const errors = new Map([
  ['expected_credit_changed', 'Jemand hat die erwartete Gutschrift gerade geändert. Prüfe sie noch einmal.'],
  ['open_amount_changed', 'Der Betrag hat sich geändert. Prüfe noch einmal, wie viel verrechnet wird.'],
  ['credit_note_used_up', 'Diese Gutschrift ist schon ganz zugeordnet.'],
  [
    'credit_exceeds_invoice',
    'Der Betrag ist höher als der Teil der Rechnung, für den du noch eine Gutschrift vormerken kannst. Prüfe den Betrag.',
  ],
  ['supplier_mismatch', 'Die Gutschrift ist von einem anderen Lieferanten.'],
  ['expected_credit_not_found', absent],
  ['expected_credit_not_open', absent],
  ['not_a_credit_note', 'Das ist keine Gutschrift. Prüfe, welchen Beleg du ausgewählt hast.'],
  ['credit_note_not_approved', notApproved],
  ['supplier_invoice_not_approved', notApproved],
  ['supplier_invoice_is_credit_note', 'Das ist eine Gutschrift. Wähle die zugehörige Rechnung.'],
  ['set_off_exceeds_open', 'Du kannst nur den offenen Betrag verrechnen. Prüfe die Beträge noch einmal.'],
]);
export function creditError(code: string): string {
  return errors.get(code) ?? invoiceRefusalText(code);
}

function breakdown({ taxes, left_out, net_cents }: SupplierInvoiceComparison) {
  const parts = taxes
    ?.filter((t) => t.net_cents)
    .map(
      (t) =>
        euro(t.net_cents) +
        ' netto' +
        (t.tax_rate_basis_points === null ? '' : ' und ' + formatTaxRate(t.tax_rate_basis_points) + ' USt.'),
    );
  const total = parts?.length ? parts.join(', ') : net_cents === null ? '' : euro(net_cents) + ' netto';
  const count = left_out.names.length;
  const name = count === 1 ? left_out.names[0] : count + ' Positionen, die nicht in der Bestellung stehen';
  const excluded = left_out.net_cents === null ? '' : ', ' + euro(left_out.net_cents) + ' netto';
  return [
    total && 'Zu viel berechnete Mengen und Preise: ' + total.replace(/\.$/, '') + '.',
    count ? 'Nicht enthalten: ' + name + excluded + '.' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** The database expects a credit only up to the total of the invoice, so none without an amount to pay. */
export function creditProposal(
  answer: SupplierInvoiceComparison | null,
  total: number,
  version: number,
): { gross: number | null; reason: string; description: string; title: string } | null {
  const comparison = currentComparison(answer, version);
  if (total <= 0 || !comparison || (comparison.gross_cents !== null && comparison.gross_cents <= 0))
    return null;
  const { rows, deviationCount } = describeComparison(comparison, null);
  const gross = comparison.gross_cents;
  if (gross === null && !deviationCount) return null;
  const reason = rows
    .flatMap(({ line, findings }) => {
      const words = findings.filter((f) => f.review && f.code !== 'article_not_on_order').map((f) => f.text);
      const net = line.overcharged_net_cents;
      return words.length
        ? [line.line_name + ': ' + words.join(', ') + (net ? ', ' + euro(net) + ' netto' : '') + '.']
        : [];
    })
    .join(' ');
  return {
    gross,
    reason,
    description: breakdown(comparison),
    title:
      gross === null
        ? (deviationCount === 1 ? '1 Abweichung' : deviationCount + ' Abweichungen') + ' prüfen'
        : euro(gross) + ' zu viel berechnet',
  };
}

type Effect = Pick<
  NoteMatches['expected_credits'][number],
  'invoice_number' | 'open_cents' | 'covered_cents' | 'set_off_cents' | 'invoice_open_cents'
>;
export function creditEffect(match: Effect, credit: number): string {
  const {
    invoice_number,
    open_cents: open,
    covered_cents: covered,
    set_off_cents: offset,
    invoice_open_cents: balance,
  } = match;
  const rest = open - covered;
  const cover = rest
    ? 'Sie deckt ' + euro(covered) + ' von ' + euro(open) + '. ' + euro(rest) + ' bleiben offen.'
    : 'Sie deckt die erwartete Gutschrift zu ' + (invoice_number || 'dieser Rechnung') + ' ganz.';
  if (!balance)
    return cover + ' Die Rechnung ist schon bezahlt, darum bleiben ' + euro(credit) + ' als Guthaben.';
  if (!rest && offset === credit && offset === covered)
    return (
      cover.slice(0, -1) +
      ' und wird mit der Rechnung verrechnet. Dort sind dann noch ' +
      euro(balance - offset) +
      ' offen.'
    );
  return (
    cover +
    ' Mit der Rechnung werden ' +
    euro(offset) +
    ' verrechnet. ' +
    (credit > offset ? euro(credit - offset) + ' bleiben als Guthaben. ' : '') +
    'Auf der Rechnung bleiben ' +
    euro(balance - offset) +
    ' offen.'
  );
}
