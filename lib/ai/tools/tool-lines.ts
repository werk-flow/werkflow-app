// What a tool's row says: its running phrase and the line under a finished read, with the record it opens.
// No server import, so the capture world writes its rows with the same lines (tests/audit/support/company).
import type { AiPageLink } from '@/lib/ai/thread-types';
import { isUuid } from '@/lib/validation/uuid';

/**
 * The line under a finished read's label, such as „3 Aufträge gefunden“, and the page of the record it read.
 * The tool read that record with the caller's context, so the caller may open its page.
 */
export type AiToolShown = { summary: string; source?: AiPageLink };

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
  const summary = [record.number, record.title].filter(Boolean).join(' · ');
  return {
    summary: summary || kind,
    source: { label: record.number ? `${kind} ${record.number}` : kind, href },
  };
}

/** A find's line: how many records matched in all, in its noun's number: „Keine Kunden gefunden“, „1 Kunde gefunden“. */
export function foundLine(total: number, one: string, many: string): AiToolShown {
  return { summary: `${total === 0 ? 'Keine' : total} ${total === 1 ? one : many} gefunden` };
}
