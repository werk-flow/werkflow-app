import { z } from '@/lib/zod';

// A person's note for WerkFlow KI (werk-flow/werkflow-planning#538): `person.md`
// per membership, one remembered thing a line. The database owns the cap and
// the change rule (app_private.ai_memory_cap, app_private.changed_person_memory)
// and applies a change again when the person approves it; this module states
// the same cap for the page and previews a change for its card.

/** The cap of a person's note in UTF-8 bytes, as app_private.ai_memory_cap holds it. */
export const PERSON_MEMORY_CAP_BYTES = 2000;

/** A new line: one line of text (`.` matches no line break), never several. */
const newLine = z.string().trim().max(300).regex(/^.+$/);
/** An existing line exactly as the note holds it, which a person may have written longer on the page. */
const existingLine = z.string().max(PERSON_MEMORY_CAP_BYTES);

/**
 * One change of `merken`: a line added at the end (`neu`), or the one line
 * equal to `alt` replaced by `neu` or removed. One flat object, as the
 * provider takes a tool's input; the refinement refuses a change whose lines
 * do not fit its action.
 */
export const personMemoryChange = z
  .strictObject({
    aktion: z.enum(['hinzufuegen', 'ersetzen', 'entfernen']),
    alt: existingLine.optional(),
    neu: newLine.optional(),
  })
  .refine(
    (change) =>
      (change.alt === undefined) === (change.aktion === 'hinzufuegen') &&
      (change.neu === undefined) === (change.aktion === 'entfernen'),
  );
export type PersonMemoryChange = z.infer<typeof personMemoryChange>;

export const noteBytes = (text: string): number => new TextEncoder().encode(text).length;

/**
 * The note with the change applied, or why not: `not_found` when `alt` is not
 * exactly one line of the note, `too_large` past the cap.
 */
export function changedNote(
  content: string,
  change: PersonMemoryChange,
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
  return noteBytes(note) > PERSON_MEMORY_CAP_BYTES ? { refused: 'too_large' } : { note };
}
