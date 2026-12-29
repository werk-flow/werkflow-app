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

// A document can be linked once per role. Local draft photos always start as supporting evidence.
function documents(draft: Draft) {
  const grouped = new Map<string, { name: string; photo: boolean; roles: Set<string> }>();
  const links = 'photos' in draft ? draft.photos : draft.attachments;
  links.forEach((item, index) => {
    const { documentId } = item;
    const name = 'name' in item ? item.name : photoName(index + 1);
    const photo = !('name' in item) || /\.(?:jpe?g|png|heic|webp)$/i.test(name);
    const doc = grouped.get(documentId) ?? { name, photo, roles: new Set<string>() };
    doc.roles.add(ATTACHMENT_ROLE['kind' in item ? item.kind : 'supporting_evidence']);
    grouped.set(documentId, doc);
  });
  return grouped;
}

const roleList = (doc: { roles: Set<string> }) => [...doc.roles].sort().join(', ');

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
  const previous = documents(before);
  const present = documents(after);
  const removed = Array.from(previous).flatMap(([id, doc]) => (present.has(id) ? [] : [doc]));
  const added = [];
  for (const [id, doc] of present) {
    const original = previous.get(id);
    if (!original) added.push(doc);
    else {
      const from = roleList(original);
      const to = roleList(doc);
      if (from !== to) result.push({ label: doc.name, before: from, after: to });
    }
  }
  const [from] = removed;
  const [to] = added;
  if (from && to && removed.length === 1 && added.length === 1) {
    const oldRoles = roleList(from);
    const newRoles = roleList(to);
    result.push({
      label: from.photo && to.photo ? REPLACED.photo : REPLACED.file,
      before: oldRoles === newRoles ? from.name : `${from.name} · ${oldRoles}`,
      after: oldRoles === newRoles ? to.name : `${to.name} · ${newRoles}`,
    });
  } else {
    for (const { name, photo } of removed)
      result.push({ label: photo ? REMOVED.photo : REMOVED.file, before: name });
    for (const { name, photo } of added)
      result.push({ label: photo ? ADDED.photo : ADDED.file, after: name });
  }
  return result;
}
