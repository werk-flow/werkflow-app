import { MetadataSection, type MetadataField } from '@/components/shared/metadata-section';
import { Marker } from '@/components/ui/marker';
import { TextLink } from '@/components/ui/text-link';
import {
  invoiceReadingTexts,
  invoiceAmountMismatch,
  skontoGuidance,
} from '@/lib/incoming-invoices/finding-text';
import { incomingRecordHref } from '@/lib/incoming-invoices/list';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';
import { formatBerlinDateTime } from '@/lib/utils';

export function InvoiceChecks({ record, skonto }: { record: InvoiceRecord; skonto: MetadataField | null }) {
  const { reading, values, duplicates, approval_refusal: refusal } = record;
  const hasTerms = reading?.findings.some((f) => f.code === 'skonto_terms');
  const terms = hasTerms && skonto;
  const other = reading && {
    ...reading,
    findings: reading.findings.filter((f) => f.code !== 'skonto_terms'),
  };
  const texts = invoiceReadingTexts(other, values);
  const mismatch =
    refusal === 'amounts_do_not_add_up' && !reading?.findings.some((f) => f.kind === 'amounts');
  const clear =
    reading?.rule_check === 'passed' &&
    !other?.findings.length &&
    (!refusal || record.state === 'approved') &&
    !!values?.supplier_id &&
    !duplicates.length;
  return (
    <div className="flex flex-col gap-2">
      {clear && (
        <Marker name="fulfilled" wrap>
          {values?.kind === 'credit_note'
            ? 'Beträge passen zusammen, keine doppelte Gutschrift gefunden.'
            : 'Beträge passen zusammen, keine doppelte Rechnung gefunden.'}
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
      {hasTerms && (
        <div className="flex flex-col gap-2">
          <Marker name="review" wrap>
            {terms
              ? skontoGuidance
              : 'Auf der Rechnung steht Skonto. Prüfe im Original, bis wann du Skonto abziehen kannst.'}
          </Marker>
          {terms && <MetadataSection variant="compact" fields={[terms]} isEditable />}
        </div>
      )}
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
