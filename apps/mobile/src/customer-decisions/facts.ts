import { WORK_ARTIFACT_KIND_LABELS, WORK_ARTIFACT_UNIT_LABELS } from '@werkflow/copy/work-artifacts';
import type { Review } from '@/customer-decisions/decisions';
import { COMMON_FIELDS, CUSTOMER_FIELDS, KIND_FIELDS } from '@/reports/report-fields';
import { KIND, LINES, photoName } from '@/report-messages';
import { ADDED, REMOVED, REPLACED, REQUIRED, NOT_REQUIRED, ATTACHMENT_ROLE } from '@/comparison-messages';
import { shownMoment } from '@/reports/typed-moment';

type Draft = Review['draft'];
type Fact = { label: string; value: string };
type Difference = { label: string; before?: string | undefined; after?: string | undefined };

/** Only the displayed kind. Use the same dates, labels and units on both sides and at hand-off. */
export function reportFacts(draft: Draft) {
  const local = 'photos' in draft;
  const kind = local ? draft.kind : draft.content.kind;
  const values = new Map<string, unknown>(Object.entries(draft.content));
  if (!local)
    for (const key of [
      'summary',
      'customerStatement',
      'requiresSignature',
      'requiresCustomerResponse',
    ] as const)
      values.set(key, draft[key]);
  values.set('capturedAt', draft.capturedAt);
  values.set('title', draft.title);
  const fields = new Map<string, Fact>();
  fields.set('kind', { label: KIND, value: WORK_ARTIFACT_KIND_LABELS[kind] });
  for (const field of [...COMMON_FIELDS, ...KIND_FIELDS[kind], ...CUSTOMER_FIELDS]) {
    const raw = values.get(field.key);
    if (raw === null || raw === undefined || raw === false || raw === '') continue;
    let value = String(raw);
    if (field.type === 'check') value = REQUIRED;
    if (field.type === 'choice') value = field.options[value] ?? value;
    if (field.type === 'day') value = value.split('-').toReversed().join('.');
    if (field.type === 'moment') {
      const { day, time } = shownMoment(value);
      value = [day, time].join(' · ');
    }
    fields.set(field.key, { label: field.label, value });
  }
  const lines = local
    ? kind === 'measurement' && draft.content.measurementLines
    : draft.content.kind === 'measurement' && draft.content.measurementLines;
  if (lines)
    lines.forEach(({ description, location, quantity, unit, note }, index) => {
      const amount = Number(String(quantity).replace(',', '.')).toString().replace('.', ',');
      fields.set('line' + index, {
        label: `${LINES} · ${index + 1}`,
        value: [description, location, `${amount} ${WORK_ARTIFACT_UNIT_LABELS[unit]}`, note]
          .filter(Boolean)
          .join('\n'),
      });
    });
  return fields;
}

export function differences(before: Draft, after: Extract<Draft, { revisionNumber: number }>) {
  const old = reportFacts(before);
  const now = reportFacts(after);
  const result: Difference[] = [];
  for (const [key, { label }] of new Map([...old, ...now])) {
    const missing =
      key === 'requiresCustomerResponse' || key === 'requiresSignature' ? NOT_REQUIRED : undefined;
    const previous = old.get(key)?.value ?? missing;
    const value = now.get(key)?.value ?? missing;
    if (previous !== value) result.push({ label, before: previous, after: value });
  }
  const originals = 'photos' in before ? before.photos : before.attachments;
  const previous = new Map(originals.map((item) => [item.documentId, item]));
  const present = new Set(after.attachments.map((item) => item.documentId));
  const removed = originals.flatMap((item, index) =>
    present.has(item.documentId) ? [] : ['name' in item ? item : { name: photoName(index + 1), photo: true }],
  );
  const added = [];
  for (const item of after.attachments) {
    const original = previous.get(item.documentId);
    if (!original) {
      added.push(item);
      continue;
    }
    const kind = 'kind' in original ? original.kind : 'supporting_evidence';
    if (kind !== item.kind)
      result.push({ label: item.name, before: ATTACHMENT_ROLE[kind], after: ATTACHMENT_ROLE[item.kind] });
  }
  const photo = (item: { name: string }) => 'photo' in item || /\.(?:jpe?g|png|heic|webp)$/i.test(item.name);
  const [from] = removed;
  const [to] = added;
  if (from && to && removed.length === 1 && added.length === 1)
    result.push({
      label: photo(from) && photo(to) ? REPLACED.photo : REPLACED.file,
      before: from.name,
      after: to.name,
    });
  else {
    for (const item of removed)
      result.push({ label: photo(item) ? REMOVED.photo : REMOVED.file, before: item.name });
    for (const item of added)
      result.push({ label: photo(item) ? ADDED.photo : ADDED.file, after: item.name });
  }
  return result;
}
