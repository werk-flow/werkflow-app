import type { SaveTextBlockInput } from './action-schemas';

// A Textbaustein: a named text for an offer's opening („einleitung“), its
// closing („schluss“) or a Position's description („position“)
// (supabase/migrations/20271105140000_keep_textbausteine_for_offers.sql).
// Inserting copies the text, so a later change leaves every offer as it is.

export const TEXT_BLOCK_KINDS = ['einleitung', 'schluss', 'position'] as const;
export type TextBlockKind = (typeof TEXT_BLOCK_KINDS)[number];

export const TEXT_BLOCK_KIND_LABELS: Record<TextBlockKind, string> = {
  einleitung: 'Einleitung',
  schluss: 'Schluss',
  position: 'Positionstext',
};

/** The longest text: an offer's opening and closing texts and a Position's description each hold this many characters. */
export const MAX_TEXT_BLOCK_CHARACTERS = 4000;

export type TextBlockListEntry = {
  id: string;
  kind: TextBlockKind;
  name: string;
  body: string;
  /** The version a save names as the one its form was filled from. */
  version: number;
  archived: boolean;
};

/**
 * The field's text with a Textbaustein added: the text alone in an empty
 * field, else after the field's text, every character of it kept, with as
 * many line breaks as make one empty line between. Null when the result
 * would exceed `max` characters, so nothing is cut.
 */
export function appendTextBlock(current: string, text: string, max: number): string | null {
  const separator = current === '' || current.endsWith('\n\n') ? '' : current.endsWith('\n') ? '\n' : '\n\n';
  const next = `${current}${separator}${text}`;
  return next.length <= max ? next : null;
}

export type TextBlockForm = { kind: TextBlockKind; name: string; body: string };

export const TEXT_BLOCK_NAME_FIELD = 'text-block-name';
export const TEXT_BLOCK_BODY_FIELD = 'text-block-body';

/** The dialog's text of a Textbaustein, or of a new one of `kind`. */
export function textBlockFormOf(entry: TextBlockListEntry | null, kind: TextBlockKind): TextBlockForm {
  return entry ? { kind: entry.kind, name: entry.name, body: entry.body } : { kind, name: '', body: '' };
}

export type ParsedTextBlock =
  | { ok: true; value: Pick<SaveTextBlockInput, 'kind' | 'name' | 'body'> }
  | { ok: false; errors: Record<string, string> };

/** The values a save sends, or a sentence per field at fault, keyed by its control's id. */
export function parseTextBlockForm(form: TextBlockForm): ParsedTextBlock {
  const errors: Record<string, string> = {};
  const name = form.name.trim();
  const body = form.body.trim();
  if (!name) errors[TEXT_BLOCK_NAME_FIELD] = 'Gib dem Textbaustein einen Namen.';
  if (!body) errors[TEXT_BLOCK_BODY_FIELD] = 'Schreib den Text, den der Baustein einfügt.';
  if (body.length > MAX_TEXT_BLOCK_CHARACTERS) {
    errors[TEXT_BLOCK_BODY_FIELD] = `Der Text hat höchstens ${String(MAX_TEXT_BLOCK_CHARACTERS)} Zeichen.`;
  }
  return Object.keys(errors).length > 0
    ? { ok: false, errors }
    : { ok: true, value: { kind: form.kind, name, body } };
}

/** The sentence of a save that failed for no reason the server named. */
export const TEXT_BLOCK_SAVE_FAILED = 'Der Textbaustein konnte nicht gespeichert werden. Versuche es erneut.';

/** The sentences of the save's refusals; the shared codes keep their sentence (describeFailure). */
export const TEXT_BLOCK_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  save_failed: TEXT_BLOCK_SAVE_FAILED,
  invalid_input: 'Eine Angabe passt nicht. Prüfe Name und Text und speichere erneut.',
  text_block_changed:
    'Jemand hat den Textbaustein gerade geändert. Schließe den Dialog und öffne ihn neu, deine Eingaben gehen dabei verloren.',
  text_block_not_found: 'Den Textbaustein gibt es nicht mehr.',
  organization_changed: 'Inzwischen ist eine andere Organisation aktiv. Lade die Seite neu.',
};
