import { z } from '@/lib/zod';

// A person's note for WerkFlow KI (werk-flow/werkflow-planning#538): `person.md`
// per membership, one remembered thing a line. The database owns the cap and
// the change rule (app_private.ai_memory_cap, app_private.changed_person_memory)
// and applies a change again when the person approves it; this module states
// the same cap for the page and previews a change for its card.

/** The cap of a person's note in UTF-8 bytes, as app_private.ai_memory_cap holds it. */
export const PERSON_MEMORY_CAP_BYTES = 2000;

const line = z.string().trim().min(1).max(300);

/**
 * One change of `merken`: a line added at the end (`neu`), or the one line
 * equal to `alt` replaced by `neu` or removed. One flat object, as the
 * provider takes a tool's input; the refinement refuses a change whose lines
 * do not fit its action.
 */
export const personMemoryChange = z
  .strictObject({
    aktion: z.enum(['hinzufuegen', 'ersetzen', 'entfernen']),
    alt: line.optional(),
    neu: line.optional(),
  })
  .refine(
    (change) =>
      (change.alt === undefined) === (change.aktion === 'hinzufuegen') &&
      (change.neu === undefined) === (change.aktion === 'entfernen'),
  );
export type PersonMemoryChange = z.infer<typeof personMemoryChange>;

export const noteBytes = (text: string): number => new TextEncoder().encode(text).length;

/**
 * The note with the change applied; `not_found` when `alt` is not exactly one
 * line of the note, `too_large` past the cap.
 */
export function changedNote(content: string, change: PersonMemoryChange): string | 'not_found' | 'too_large' {
  const lines = content === '' ? [] : content.split('\n');
  const added = change.neu === undefined ? [] : [change.neu];
  let next = [...lines, ...added];
  if (change.aktion !== 'hinzufuegen') {
    const at = change.alt === undefined ? -1 : lines.indexOf(change.alt);
    if (at < 0 || lines.lastIndexOf(lines[at] ?? '') !== at) return 'not_found';
    next = lines.toSpliced(at, 1, ...added);
  }
  const text = next.join('\n');
  return noteBytes(text) > PERSON_MEMORY_CAP_BYTES ? 'too_large' : text;
}
