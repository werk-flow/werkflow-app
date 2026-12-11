import { z } from '@/lib/zod';

// The notes of WerkFlow KI, one remembered thing a line: a person's `person.md`
// per membership (werk-flow/werkflow-planning#538), and the organization's
// `betrieb.md` and `regeln.md` (#539). The database owns the caps and the
// change rule (app_private.ai_memory_cap, app_private.organization_memory_cap,
// app_private.changed_person_memory) and applies a change again when it is
// approved; this module states the same caps for the pages and previews a change.

/** The cap of a person's note in UTF-8 bytes, as app_private.ai_memory_cap holds it. */
export const PERSON_MEMORY_CAP_BYTES = 2000;
/** The cap of each organization document in UTF-8 bytes, as app_private.organization_memory_cap holds it. */
export const ORGANIZATION_MEMORY_CAP_BYTES = 2000;

/** The organization layer's documents: how the company works, and its standing rules. */
export const ORGANIZATION_DOCUMENTS = ['betrieb', 'regeln'] as const;
export type OrganizationMemoryDocument = (typeof ORGANIZATION_DOCUMENTS)[number];
export const ORGANIZATION_DOCUMENT_LABELS: Record<OrganizationMemoryDocument, string> = {
  betrieb: 'Über den Betrieb',
  regeln: 'Regeln',
};
/** The settings page where Admin and Büro read, change and review the organization's memory. */
export const ORGANIZATION_MEMORY_PATH = '/einstellungen/organisation/ki-wissen';

/** A new line: one line of text (`.` matches no line break), never several. */
const newLine = z.string().trim().max(300).regex(/^.+$/);
/** An existing line exactly as the note holds it, which a person may have written longer on the page. */
const existingLine = z.string().max(PERSON_MEMORY_CAP_BYTES);

const lineChange = {
  aktion: z.enum(['hinzufuegen', 'ersetzen', 'entfernen']),
  alt: existingLine.optional(),
  neu: newLine.optional(),
};
const lineChangeObject = z.strictObject(lineChange);
type LineChange = z.infer<typeof lineChangeObject>;
/** Whether a change's lines fit its action. */
const fitsAction = (change: LineChange): boolean =>
  (change.alt === undefined) === (change.aktion === 'hinzufuegen') &&
  (change.neu === undefined) === (change.aktion === 'entfernen');

/**
 * One change of `merken`: a line added at the end (`neu`), or the one line
 * equal to `alt` replaced by `neu` or removed. One flat object, as the
 * provider takes a tool's input; the refinement refuses a change whose lines
 * do not fit its action.
 */
export const personMemoryChange = lineChangeObject.refine(fitsAction);

/** One change of `betrieb_merken`: the same change to one organization document. */
export const organizationMemoryChange = z
  .strictObject({ dokument: z.enum(ORGANIZATION_DOCUMENTS), ...lineChange })
  .refine(fitsAction);

export const noteBytes = (text: string): number => new TextEncoder().encode(text).length;

/**
 * The note with the change applied, or why not: `not_found` when `alt` is not
 * exactly one line of the note, `too_large` past `cap`.
 */
export function changedNote(
  content: string,
  change: LineChange,
  cap: number = PERSON_MEMORY_CAP_BYTES,
): { note: string } | { refused: 'not_found' | 'too_large' } {
  const lines = content === '' ? [] : content.split('\n');
  const added = change.neu === undefined ? [] : [change.neu];
  let next = [...lines, ...added];
  if (change.aktion !== 'hinzufuegen') {
    const at = change.alt === undefined ? -1 : lines.indexOf(change.alt);
    if (at < 0 || lines.lastIndexOf(lines[at] ?? '') !== at) return { refused: 'not_found' };
    next = lines.toSpliced(at, 1, ...added);
  }
  const note = next.join('\n');
  return noteBytes(note) > cap ? { refused: 'too_large' } : { note };
}
