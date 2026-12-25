// What a tool's row says: its running phrase and the line under a finished read, with the record it opens.
// No server import, so the capture world writes its rows with the same lines (tests/audit/support/company).
import type { AiPageLink, AiToolRow } from '@/lib/ai/thread-types';
import { isUuid } from '@/lib/validation/uuid';

/**
 * The line under a finished read's label, such as „3 Aufträge gefunden“, and the page of the record it read.
 * The tool read that record with the caller's context, so the caller may open its page.
 */
export type AiToolShown = { summary: string; source?: AiPageLink; jobs?: AiToolRow['jobs'] };

/**
 * A running phrase that names its object when the input carries a readable one, never a bare id: the panel
 * names its record by id. `fallback` says what the tool does without an object.
 */
export function namedDoing(
  object: string | undefined,
  named: (object: string) => string,
  fallback: string,
): string {
  return object && !isUuid(object) ? named(object) : fallback;
}

/** A read of one record that found none. */
export const NOTHING_FOUND: AiToolShown = { summary: 'Nicht gefunden' };

/**
 * A read of one record: its number and title, and its page as `kind` and number name it: „Auftrag A-12“.
 * The tool read it with the caller's context, as the page does.
 */
export function recordLine(
  kind: string,
  record: { number: string | null; title: string | null },
  href: string,
): AiToolShown {
  const label = record.number ? `${kind} ${record.number}` : kind;
  return {
    summary: [`${label} gelesen`, record.title].filter(Boolean).join(' · '),
    source: { label, href },
  };
}

const FILTERS = {
  offen: 'Offen',
  ohne_termin: 'Ohne Termin',
  geparkt: 'Geparkt',
  abgeschlossen: 'Abgeschlossen',
} as const;

/** The total matches, even when the tool returns only the first page. */
export function foundLine(
  total: number,
  one: string,
  many: string,
  input: { suche: string; bereich?: keyof typeof FILTERS; kundeId?: string | undefined; more?: boolean },
): AiToolShown {
  const count = total === 0 ? 'Keine' : input.more ? `${total} oder mehr` : total;
  const summary = [
    `${count} ${total === 1 ? one : many} gefunden`,
    namedDoing(input.suche, (query) => `nach „${query}“ gesucht`, ''),
    input.bereich && `nach „${FILTERS[input.bereich]}“ gefiltert`,
    input.kundeId && 'auf einen Kunden eingegrenzt',
  ];
  return { summary: summary.filter(Boolean).join(' · ') };
}

/** Older reads stored the infinitive in their label. Drafts and confirmations keep their verbs. */
export function toolLabel(row: AiToolRow): string {
  return row.control === 'read' ? row.label.replace(/ (?:lesen|finden)$/, '') : row.label;
}

/** Older record summaries held just the number and title. Keep their saved text, including any further separators. */
export function singleToolLine(row: AiToolRow): string {
  const label = toolLabel(row);
  const { summary } = row;
  if (row.control !== 'read' || row.outcome !== 'ok' || !summary) return label;
  if (summary === NOTHING_FOUND.summary) return `${label} nicht gefunden`;
  if (!/^(Auftrag|Anfrage|Angebot) lesen$/.test(row.label)) return summary;
  if (row.source?.label === label)
    return summary === label ? `${label} gelesen` : `${label} gelesen · ${summary}`;
  const [number, ...title] = summary.split(' · ');
  return [`${label} ${number} gelesen`, ...title].join(' · ');
}
