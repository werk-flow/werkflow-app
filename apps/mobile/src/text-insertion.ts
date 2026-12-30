import { requireNativeModule } from 'expo';
import { findNodeHandle, type TextInputInstance } from 'react-native';

/** Where words belong. The text and its selection, in UTF-16 units, prove later that nobody typed since. */
export interface Place {
  tag: number;
  limit: number | undefined;
  text: string;
  start: number;
  end: number;
}
export type Refusal =
  | 'moved'
  | 'changed'
  /** The words do not fit in the field's limit. */
  | 'full'
  | 'locked'
  /** The field left the screen, or was locked and unlocked since: that mounts another one. */
  | 'gone'
  /** Only the iPhone: a keyboard with marked text, such as Japanese, waits for a choice. */
  | 'composing'
  /** An edge of the selection lies inside a character such as an emoji. */
  | 'split';
export type Insertion = { outcome: 'inserted' } | { outcome: 'refused'; reason: Refusal; words: string };

const native = requireNativeModule<{
  note: (tag: number) => Promise<Pick<Place, 'text' | 'start' | 'end'> | null>;
  insert: (
    tag: number,
    text: string,
    start: number,
    end: number,
    limit: number | null,
    words: string,
  ) => Promise<'inserted' | Refusal>;
}>('WerkFlowTextInsertion');

/**
 * Notes the cursor or selection of a multi-line field, or answers `null` once the field is gone. `limit` is
 * its `maxLength`. On Android this also ends the keyboard's hold on the last word, without a change.
 */
export async function notePlace(field: TextInputInstance | null, limit?: number): Promise<Place | null> {
  const tag = findNodeHandle(field);
  const noted = tag ? await native.note(tag) : null;
  return tag && noted ? { tag, limit, ...noted } : null;
}

/**
 * Puts the words there exactly as they are. The field then reports its new text through `onChange`, as after
 * typing. A refusal leaves the field alone and returns the words: note the same field again to offer them.
 */
export async function insertWords(place: Place, words: string): Promise<Insertion> {
  if (!words) return { outcome: 'inserted' };
  const { tag, limit, text, start, end } = place;
  const answer = await native.insert(tag, text, start, end, limit ?? null, words);
  return answer === 'inserted' ? { outcome: answer } : { outcome: 'refused', reason: answer, words };
}
