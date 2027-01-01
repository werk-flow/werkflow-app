import Link from 'next/link';
import { ListResultRow } from '@/components/shared/list-rows';
import { Pencil } from 'lucide-react';
import type { RecordStep } from '@/components/shared/record-groups';
import type { useMonthPartner } from './month-partner';
import { Button } from '@/components/ui/button';
import type { MonthPreview } from '@/lib/accounting/month-preview';
import { indexOfCase } from '@/lib/settings/accounting';
import { MONTHS_BACK } from './month-skeleton';

type Finding = MonthPreview['findings'][number];
const names = new Intl.ListFormat('de-DE');

function monthTarget(f: Finding) {
  if (f.reason === 'account_missing' || f.reason === 'account_not_allowed') {
    const i = indexOfCase(f);
    if (i >= 0) return `/einstellungen/buchhaltung?konto=${i}`;
  }
  if (f.reason === 'earlier_period' && f.month.startsWith('20'))
    return `${MONTHS_BACK.href}/${f.month.slice(0, 7)}`;
  if (f.repair?.kind === 'numbering') return '/einstellungen/rechnungen';
  if (f.repair?.kind === 'invoice' && f.documents.length === 1 && f.documents[0]?.invoice_id)
    return `/rechnungen/${f.documents[0].invoice_id}`;
  return null;
}

function findingAddress(
  field: Extract<Finding, { reason: 'partner_address_not_allowed' }>['fields'][number],
) {
  if (field.field === 'address_lines') return 'Mehr als zwei Adresszeilen';
  if ('characters' in field) {
    if (field.length > field.max_length)
      return `${field.label} mit ${field.length} Zeichen, höchstens ${field.max_length}`;
    return `${field.label} mit nicht erlaubten Zeichen (${names.format(field.characters)})`;
  }
  return field.value ? `${field.label} „${field.value}“ ist ungültig` : `${field.label} fehlt`;
}

function findingWords(f: Finding) {
  const { sentence } = f;
  const partners = names.format([...new Set(f.partners.flatMap((p) => (p.name ? [p.name] : [])))]);
  const numbers = names.format(f.documents.flatMap((d) => (d.document_number ? [d.document_number] : [])));
  const name = f.reason === 'partner_name_not_allowed' ? f.value?.trim() : null;
  const address =
    f.reason === 'partner_address_not_allowed' ? names.format(f.fields.map(findingAddress)) : '';
  const detail = [
    name && sentence,
    partners !== name && f.reason !== 'account_missing' && partners,
    address,
    numbers && `Betrifft ${numbers}`,
    f.reason === 'account_missing' && 'Frag deine Steuerberatung nach dem Konto',
  ]
    .filter(Boolean)
    .join('. ');
  return { title: name || sentence, detail: detail ? detail + '.' : '' };
}

type Partner = ReturnType<typeof useMonthPartner>;
function partnerAction(f: Finding, partner: Partner, id?: string) {
  const repair = f.repair;
  if (!repair || !['numbers', 'number', 'address', 'name'].includes(repair.kind)) return null;

  return {
    id: 'partner',
    icon: Pencil,
    label: repair.label,
    onClick: () => void partner.open(f, id ? [id] : f.clientIds),
    pending: partner.opening === f,
    disabled: !!partner.opening,
  };
}

function repairButtons(f: Finding, partner: Partner) {
  const href = monthTarget(f);
  if (href && f.repair)
    return (
      <Button variant="outline" size="sm" asChild>
        <Link href={href}>{f.repair.label}</Link>
      </Button>
    );
  const multi = f.reason === 'account_used_twice';
  if (!partnerAction(f, partner)) return null;
  return (multi ? f.clientIds : [undefined]).map((id) => {
    const action = partnerAction(f, partner, id);
    if (!action) return null;
    const customer = id ? f.partners.find((p) => p.client_id === id)?.name : null;
    return (
      <div key={id ?? 'repair'}>
        {customer && <p className="text-sm wrap-anywhere">{customer}</p>}
        <Button
          aria-label={customer ? action.label + ' · ' + customer : undefined}
          variant="outline"
          size="sm"
          onClick={action.onClick}
          pending={action.pending}
          disabled={action.disabled}
        >
          {action.label}
        </Button>
      </div>
    );
  });
}
export function monthStep(preview: MonthPreview, partner: Partner): Exclude<RecordStep, { kind: 'loading' }> {
  const [first, ...rest] = preview.findings;
  if (!first)
    return { title: 'Der Monat hat zu viele Buchungen für eine Datei. Bitte melde das dem Support.' };
  const { title, detail } = findingWords(first);
  const more =
    rest.length === 1
      ? 'Danach ist noch 1 Punkt zu klären.'
      : `Danach sind noch ${rest.length} Punkte zu klären.`;
  const action = first.reason === 'account_used_twice' ? null : partnerAction(first, partner);
  return {
    title,
    detail: rest.length ? `${detail ? detail + ' ' : ''}${more}` : detail,
    ...(action ? { action } : { content: repairButtons(first, partner) }),
  };
}
export function MonthFindings({
  findings,
  partner,
}: {
  findings: MonthPreview['findings'];
  partner: Partner;
}) {
  return findings.slice(1).map((f, i) => {
    const { title, detail } = findingWords(f);
    return <ListResultRow key={i} title={title} meta={detail} below={repairButtons(f, partner)} />;
  });
}
