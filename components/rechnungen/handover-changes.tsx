import { ListResultRow } from '@/components/shared/list-rows';
import { bookingDirection, type MonthPreview } from '@/lib/accounting/month-preview';
import { formatScreenEuroCents, formatTaxRate } from '@/lib/document-rendering/format';
import { formatGermanDate } from '@/lib/utils';

type Changes = NonNullable<MonthPreview['changes']>;
type Booking = Changes['documents'][number]['bookings'][number];
type Partner = Changes['partners'][number];
const settings: Record<string, string> = {
  chart: 'Kontenrahmen',
  adviser_number: 'Beraternummer',
  client_number: 'Mandantennummer',
  account_length: 'Sachkontenlänge',
  fiscal_year_start_month: 'Erster Monat des Wirtschaftsjahres',
  reversal_style: 'Stornobuchung',
} satisfies Record<keyof Changes['settings'], string>;

function settingValue(value: string | number) {
  if (value === 'general_reversal') return 'Generalumkehr';
  if (value === 'reversed_booking') return 'Gegenbuchung';
  return value;
}

function bookingFields(line: NonNullable<Booking['after']>) {
  return [
    ['Konto', line.contra_account_number],
    ['Debitorennummer', line.account_number],
    ['Steuerschlüssel', line.tax_key],
    ['Belegnummer', line.document_number],
    ['Datum', formatGermanDate(line.document_date, { empty: '—' })],
    ['Seite', line.side === 'debit' ? 'Soll' : 'Haben'],
    ['Betrag', line.amount_cents === null ? null : formatScreenEuroCents(line.amount_cents)],
  ] as const;
}

function bookingDifference(booking: Booking, lines: Booking[], split: boolean) {
  const { before, after, tax_rate_basis_points: rate, purpose } = booking;
  const purposeLabel = purpose === 'deposit' ? 'Anzahlung' : purpose === 'progress' ? 'Abschlag' : 'Rechnung';
  if (!before || !after) {
    const line = before ?? after;
    if (!line) throw new Error('accounting_change_missing');
    const others = lines
      .flatMap((other) => (other === booking ? [] : [other.before, other.after]))
      .filter((other) => other !== null);
    const detail = [
      bookingDirection(line.account_number, line.contra_account_number, line.side),
      line.amount_cents !== null && formatScreenEuroCents(line.amount_cents),
      purpose && lines.some((other) => other.purpose !== purpose) && purposeLabel,
      rate !== null && lines.some((other) => other.tax_rate_basis_points !== rate) && formatTaxRate(rate),
      line.tax_key &&
        others.some((other) => other.tax_key !== line.tax_key) &&
        'Steuerschlüssel ' + line.tax_key,
      line.document_number &&
        others.some((other) => other.document_number !== line.document_number) &&
        'Belegnummer ' + line.document_number,
      line.document_date &&
        others.some((other) => other.document_date !== line.document_date) &&
        formatGermanDate(line.document_date, { empty: '' }),
    ].filter(Boolean);
    return (before ? 'Entfällt: ' : 'Neu: ') + detail.join(', ');
  }
  const prefix = split ? purposeLabel + (rate === null ? '' : ' ' + formatTaxRate(rate)) + ': ' : '';
  return prefix + accountingDifferences(bookingFields(before), bookingFields(after));
}

type Fields = ReadonlyArray<readonly [string, string | null]>;
function accountingDifferences(old: Fields, current: Fields) {
  return current
    .flatMap(([label, value], i) => {
      const prior = old[i]?.[1];
      return prior === value ? [] : [label + ' ' + (value ?? '—') + ' statt ' + (prior ?? '—')];
    })
    .join(', ');
}
function partnerFields(card: NonNullable<Partner['after']>[number]): Fields {
  return [
    ['Art', card.holder_kind === 'company' ? 'Unternehmen' : 'Person'],
    ['Name', card.name],
    ['Vorname', card.first_name],
    ['Straße', card.street],
    ['Adresszusatz', card.address_addition],
    ['PLZ', card.postal_code],
    ['Ort', card.city],
    ['Land', card.country_code],
    ['USt-IdNr.', card.vat_id],
  ];
}

function partnerText(cards: Partner['after']) {
  return (
    cards
      ?.map((card) =>
        partnerFields(card)
          .flatMap(([label, value]) => (value ? [label + ' ' + value] : []))
          .join(', '),
      )
      .join(' · ') ?? '—'
  );
}

function PartnerDifference({ partner: { before, after } }: { partner: Partner }) {
  // The file can carry several addresses for one customer. Only a single pair has an unambiguous match.
  if (before?.length === 1 && after?.length === 1 && before[0] && after[0]) {
    const identity = [after[0].first_name, after[0].name].filter(Boolean).join(' ');
    return (
      <ListResultRow
        title={identity || 'Kundendaten'}
        meta={accountingDifferences(partnerFields(before[0]), partnerFields(after[0]))}
      />
    );
  }
  return <ListResultRow title="Kundendaten" meta={partnerText(after) + ' statt ' + partnerText(before)} />;
}

export function HandoverChanges({ preview, changes }: { preview: MonthPreview; changes: Changes }) {
  const documents = new Map(preview.documents.map((d) => [d.source_id + ':' + d.is_reversal, d]));
  return (
    <>
      {changes.documents.map((change) => {
        const key = change.source_id + ':' + change.is_reversal;
        const doc = documents.get(key);
        return (
          <ListResultRow
            key={key}
            title={change.document_number || 'Rechnungsnummer fehlt'}
            status={
              doc &&
              doc.sum_cents !== null && (
                <strong className="tabular-nums">{formatScreenEuroCents(doc.sum_cents)}</strong>
              )
            }
            meta={
              <>
                {doc?.partner.name && <span>{doc.partner.name}</span>}
                {change.is_reversal && <span>Storno</span>}
                {change.bookings.map((line, i) => (
                  <span key={i}>
                    {bookingDifference(
                      line,
                      change.bookings,
                      change.bookings.length > 1 || (doc?.bookings.length ?? 0) > 1,
                    )}
                  </span>
                ))}
              </>
            }
          />
        );
      })}
      {changes.partners.map((partner) => (
        <PartnerDifference key={partner.holder_id} partner={partner} />
      ))}
      {Object.entries(changes.settings).map(
        ([key, pair]) =>
          pair && (
            <ListResultRow
              key={key}
              title="Einstellungen"
              meta={settings[key] + ' ' + settingValue(pair.after) + ' statt ' + settingValue(pair.before)}
            />
          ),
      )}
    </>
  );
}
