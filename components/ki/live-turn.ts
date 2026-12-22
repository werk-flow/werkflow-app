import type { AiUploadedFile } from '@/lib/ai/files/types';
import { commandOf } from '@/lib/ui/ki-rows';
import type { TimelineEntry, TimelineMessage } from './ki-timeline';

// A turn this tab sent, from the message to the answer's end, and the timeline items it shows as until a
// read of the thread holds them (use-ki-chat.ts).

export type LiveTurn = {
  threadId: string;
  commandId: string;
  /** The draft the message came from: a refusal puts it back there. */
  draft: string;
  /** A new chat's thread, which exists only once the message is saved. */
  provisional: boolean;
  /** The person's message: one object for the whole turn, so it never renders again while the answer streams. */
  user: TimelineMessage;
  /** The uploads the message attaches, and their file items as the timeline shows them. */
  uploads: readonly AiUploadedFile[];
  files: readonly TimelineMessage[];
  answer: string;
  /** The answer's sequence in its thread, from the moment the message is saved. */
  answerSequence: number;
  started: boolean;
  /** When the server saved the answer, from the turn's start; null until then. */
  at: string | null;
  /** The answer's length when the person pressed „Stopp“: the screen holds it there until the end. */
  stoppedAt: number | null;
  end: { status: 'complete' | 'failed' | 'cancelled'; message: string | null } | null;
  /** A tapped answer to a question: a refusal keeps it out of the typed draft. */
  tap: boolean;
};

export function userMessage(
  commandId: string,
  text: string,
  sequence: number,
  unconfirmed: boolean,
  at?: string,
): TimelineMessage {
  return {
    key: `${commandId}:user`,
    sequence,
    role: 'user',
    status: 'complete',
    text,
    failure: null,
    ...(at ? { at } : {}),
    ...(unconfirmed ? { unconfirmed } : {}),
  };
}

/** The file item an upload becomes in the thread, under the key the server gives it. */
export function fileMessage(
  commandId: string,
  upload: AiUploadedFile,
  sequence: number,
  unconfirmed: boolean,
): TimelineMessage {
  return {
    key: `${commandId}:file:${upload.fileId}`,
    sequence,
    role: 'file',
    status: 'complete',
    text: '',
    failure: null,
    file: { ...upload, origin: 'upload' },
    ...(unconfirmed ? { unconfirmed } : {}),
  };
}

export function answerMessage(live: LiveTurn): TimelineMessage {
  return {
    key: `${live.commandId}:assistant`,
    sequence: live.answerSequence,
    role: 'assistant',
    status: live.end?.status ?? 'streaming',
    // Held still only until the end: an answer that completed before the stop landed is whole.
    text: live.stoppedAt === null || live.end ? live.answer : live.answer.slice(0, live.stoppedAt),
    failure: live.end?.message ?? null,
    ...(live.at ? { at: live.at } : {}),
  };
}

export const isRunningAnswer = (entry: TimelineEntry): entry is TimelineMessage =>
  entry.role === 'assistant' && entry.status === 'streaming';

/** A found answer whose stop is on its way holds still at `at`, like the page's own; its end shows it whole. */
export function heldStill(entry: TimelineEntry, held: { commandId: string; at: number }): TimelineEntry {
  return isRunningAnswer(entry) && commandOf(entry.key) === held.commandId
    ? { ...entry, text: entry.text.slice(0, held.at) }
    : entry;
}
