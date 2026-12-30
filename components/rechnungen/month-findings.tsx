import Link from 'next/link';
import { ListResultRow } from '@/components/shared/list-rows';
import { ListRow } from '@/components/ui/list-row';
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
function repairLink(f: Finding) {
  const href = monthTarget(f);
  return href && f.repair ? (
    <Button variant="outline" size="sm" asChild>
      <Link href={href}>{f.repair.label}</Link>
    </Button>
  ) : null;
}
export function monthStep(preview: MonthPreview) {
  const [first, ...rest] = preview.findings;
  if (!first)
    return {
      title:
        preview.closeBlocker === 'accounting_export_too_large'
          ? 'Der Monat hat zu viele Buchungen für eine Datei. Bitte melde das dem Support.'
          : 'Alles geklärt',
    };
  const { title, detail } = findingWords(first);
  const more =
    rest.length === 1
      ? 'Danach ist noch 1 Punkt zu klären.'
      : `Danach sind noch ${rest.length} Punkte zu klären.`;
  return {
    title,
    detail: rest.length ? `${detail ? detail + ' ' : ''}${more}` : detail,
    content: repairLink(first),
  };
}
export function MonthFindings({ findings }: { findings: MonthPreview['findings'] }) {
  return findings.slice(1).map((f, i) => {
    const { title, detail } = findingWords(f);
    const link = repairLink(f);
    return (
      <ListResultRow key={i} title={title} meta={detail}>
        {link && <ListRow variant="record">{link}</ListRow>}
      </ListResultRow>
    );
  });
}
