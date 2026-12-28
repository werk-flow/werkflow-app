import { Marker } from '@/components/ui/marker';
import { TextLink } from '@/components/ui/text-link';
import { invoiceReadingTexts, invoiceAmountMismatch } from '@/lib/incoming-invoices/finding-text';
import { incomingRecordHref } from '@/lib/incoming-invoices/list';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { formatBerlinDateTime } from '@/lib/utils';

export function InvoiceChecks({ record }: { record: InvoiceRecord }) {
  const { reading, values, duplicates, approval_refusal: refusal } = record;
  const texts = invoiceReadingTexts(reading, values);
  const mismatch =
    refusal === 'amounts_do_not_add_up' && !reading?.findings.some((f) => f.kind === 'amounts');
  const clear =
    reading?.rule_check === 'passed' &&
    !reading.findings.length &&
    !refusal &&
    !!values?.supplier_id &&
    !duplicates.length;
  return (
    <div className="flex flex-col gap-2">
      {clear && (
        <Marker name="fulfilled" wrap>
          Beträge passen zusammen, keine doppelte Rechnung gefunden.
        </Marker>
      )}
      {!clear &&
        texts.map((text, index) => (
          <div key={text}>
            <Marker
              name={reading?.rule_check === 'passed' && index === texts.length - 1 ? 'fulfilled' : 'review'}
              wrap
            >
              {text}
            </Marker>
          </div>
        ))}
      {mismatch && (
        <Marker name="conflict" wrap>
          {invoiceAmountMismatch}
        </Marker>
      )}
      {values && !values.supplier_id && !duplicates.length && (
        <Marker name="review" wrap>
          Ob es die Rechnung schon gibt, prüft WerkFlow, sobald der Lieferant zugeordnet ist.
        </Marker>
      )}
      {duplicates.map((match) => {
        const number = match.invoice_number ?? formatBerlinDateTime(match.registered_at);
        return (
          <div key={match.id}>
            <Marker name="review" wrap>
              <span>
                {match.same_file
                  ? 'Diese Rechnung gibt es schon: ' + number
                  : match.same_number
                    ? 'Vielleicht doppelt: ' + number
                    : 'Gleicher Lieferant, Betrag und Tag wie ' +
                      number +
                      '. Prüfe, ob es dieselbe Leistung ist.'}{' '}
                <TextLink href={incomingRecordHref(match.id)}>Ansehen</TextLink>
              </span>
            </Marker>
          </div>
        );
      })}
    </div>
  );
}
