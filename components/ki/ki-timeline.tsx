'use client';

import { useLayoutEffect, useRef, useState } from 'react';

import { ChatAnswerActions, type ChatAnswerState, ChatMessage } from '@/components/shared/chat-message';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import type { AiChatMessage, AiThreadRow } from '@/lib/ai/thread-types';
import { AI_TURN_FAILURE_MESSAGES } from '@/lib/ai/turn-messages';
import {
  type AiCardEntry,
  type AiChecksEntry,
  type AiSourcesEntry,
  commandOf,
  failureExplanation,
  finalWholeAnswer,
  questionAnswer,
  rowRunning,
  runningStep,
  timelineEntries,
} from '@/lib/ui/ki-rows';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { formatBerlin } from '@/lib/utils';
import { KiApprovalCard } from './ki-approval-card';
import { KiFileCard } from './ki-file-card';
import { KiChecks, KiQuestion, KiSources, KiTodoList, KiToolRow } from './ki-rows';
import { useVirtualTimeline } from './use-virtual-timeline';

/** A message in the timeline; `unconfirmed` until the server saved it. */
export type TimelineMessage = AiChatMessage & { unconfirmed?: boolean };

/** An entry of the timeline: a message, or a row of the agent's work. */
export type TimelineEntry = TimelineMessage | AiThreadRow;
/**
 * What the person can do with this page's turn: stop its running answer, send the question of the failed
 * answer `resend.key` again, or ask the question of the whole answer `again.key` again („Neu antworten“).
 */
export type AnswerActions = {
  /** „Stopp“ under the running answer `key`: the page's own turn, or one it found running in the thread. */
  stop: { key: string; stopping: boolean; onStop: () => void } | null;
  resend: { key: string; onResend: () => void } | null;
  again: { key: string; onAgain: () => void } | null;
};
/** The card that waits for the person, by the turn that proposed it, ready to decide. */
/** The turn whose changes wait for the person, the keys of those changes, and their card. */
export type WaitingCard = { turn: string; keys: ReadonlySet<string>; card: React.ReactElement } | null;

const isMessage = (entry: TimelineEntry): entry is TimelineMessage =>
  entry.role === 'user' || entry.role === 'assistant' || entry.role === 'file';

/**
 * One message. The React Compiler keeps a finished message's render while
 * another one streams; inside a streaming answer only its last block renders
 * (AiMarkdown, brief non-negotiable 3).
 */
function KiMessage({
  organizationId,
  message,
  step,
  explanation,
  stop,
  onResend,
  footer,
}: {
  organizationId: string;
  message: TimelineMessage;
  /** What a running answer does now. */
  step: string | null;
  /** What a failed answer means for its question. */
  explanation: string | null;
  stop: AnswerActions['stop'];
  onResend: (() => void) | null;
  /** What follows an answer inside its item (TurnFooter). */
  footer: React.ReactNode;
}) {
  'use memo';
  if (message.role === 'file')
    return (
      <li {...unconfirmedMarker(message.unconfirmed)}>
        <KiFileCard
          organizationId={organizationId}
          file={message.file}
          unconfirmed={message.unconfirmed === true}
        />
      </li>
    );
  const time = message.at ? formatBerlin(message.at, 'time') : undefined;
  if (message.role === 'user')
    return <ChatMessage kind="user" text={message.text} time={time} unconfirmed={message.unconfirmed} />;
  const state: ChatAnswerState =
    message.status === 'streaming'
      ? { kind: 'writing', step, stop }
      : message.failure === null
        ? { kind: 'done' }
        : message.failure === AI_TURN_FAILURE_MESSAGES.stopped
          ? { kind: 'stopped', note: message.failure }
          : { kind: 'failed', explanation: explanation ?? message.failure, onResend };
  return (
    <ChatMessage
      kind="assistant"
      speaker={AI_PRODUCT_NAME}
      text={message.text}
      time={time}
      state={state}
      footer={footer}
    />
  );
}

/**
 * The changes a turn proposed, on one card below its answer: the waiting card ready to decide, else what
 * became of each change, or the changes while a turn runs.
 */
function KiCard({
  entry,
  waiting,
  footer,
}: {
  entry: AiCardEntry;
  waiting: WaitingCard;
  /** What follows the card inside its item (TurnFooter). */
  footer: React.ReactNode;
}): React.JSX.Element {
  'use memo';
  if (waiting?.turn !== entry.turn)
    return (
      <li className="space-y-3">
        <KiApprovalCard rows={entry.rows} />
        {footer}
      </li>
    );
  // A change of the turn that expired or was decided meanwhile keeps its own state beside the waiting ones.
  const settled = entry.rows.filter((row) => !waiting.keys.has(row.key));
  return (
    <li className="space-y-3">
      {settled.length > 0 && <KiApprovalCard rows={settled} />}
      {waiting.card}
      {footer}
    </li>
  );
}

/** A row of the agent's work, with what it derives from the rest of the thread. */
function KiRow({
  row,
  entries,
  thread,
  opened,
  onToggle,
}: {
  row: AiThreadRow;
  entries: readonly TimelineEntry[];
  thread: { organizationId: string; threadId: string; running: boolean; onAnswer: (text: string) => void };
  opened: ReadonlySet<string>;
  onToggle: (key: string) => void;
}): React.JSX.Element {
  'use memo';
  if (row.role === 'todo') return <KiTodoList row={row} />;
  if (row.role === 'question') {
    const state = questionAnswer(entries, row);
    return (
      <KiQuestion
        row={row}
        answered={typeof state === 'object' ? state.answered : null}
        open={state === 'open' && !thread.running}
        onAnswer={thread.onAnswer}
      />
    );
  }
  return (
    <KiToolRow
      row={row}
      running={rowRunning(entries, row)}
      organizationId={thread.organizationId}
      threadId={thread.threadId}
      open={opened.has(row.key)}
      onToggle={() => onToggle(row.key)}
    />
  );
}

/** The end of a turn: the pages its reads read („Quellen“), and „Kopieren“ under the final whole answer. */
type Footer = { sources: AiSourcesEntry | null; answer: { key: string; text: string } | null };

function TurnFooter({ footer, again }: { footer: Footer; again: AnswerActions['again'] }) {
  'use memo';
  const { sources, answer } = footer;
  return (
    <>
      {sources && <KiSources sources={sources.sources} />}
      {answer && (
        <ChatAnswerActions
          text={answer.text}
          onAnswerAgain={again?.key === answer.key ? again.onAgain : null}
        />
      )}
    </>
  );
}

/**
 * Where each turn ends, as the ki-chat mockup draws it: its sources and the final whole answer's „Kopieren“
 * stand inside the turn's last answer or card, so each item of the list is one message, card or row. A turn
 * with neither keeps its sources as an item of their own.
 */
function turnFooters(
  entries: readonly ShownEntry[],
  whole: { key: string; text: string } | null,
): { shown: ShownEntry[]; footers: Map<string, Footer> } {
  const hosts = new Map<string, string>();
  for (const entry of entries)
    if (entry.role === 'card' || entry.role === 'assistant') hosts.set(commandOf(entry.key), entry.key);
  const footers = new Map<string, Footer>();
  const footer = (host: string): Footer => {
    const found = footers.get(host) ?? { sources: null, answer: null };
    footers.set(host, found);
    return found;
  };
  if (whole) {
    const host = hosts.get(commandOf(whole.key));
    if (host) footer(host).answer = whole;
  }
  const shown = entries.filter((entry) => {
    if (entry.role !== 'sources') return true;
    const host = hosts.get(commandOf(entry.key));
    if (host) footer(host).sources = entry;
    return !host;
  });
  return { shown, footers };
}

/** An entry of the timeline as the list renders it: a message, a card, the turn's checks or sources, or a row. */
type ShownEntry = TimelineEntry | AiCardEntry | AiChecksEntry | AiSourcesEntry;

/** One entry of the timeline as it renders: a message, a card, the turn's checks or sources, or a row. */
function KiEntry({
  entry,
  footer,
  messages,
  actions,
  waiting,
  thread,
  opened,
  onToggle,
}: {
  entry: ShownEntry;
  /** The end of the turn, when this entry is its last answer or card. */
  footer: Footer | undefined;
  messages: readonly TimelineEntry[];
  actions: AnswerActions;
  waiting: WaitingCard;
  thread: { organizationId: string; threadId: string; running: boolean; onAnswer: (text: string) => void };
  opened: ReadonlySet<string>;
  onToggle: (key: string) => void;
}): React.JSX.Element {
  'use memo';
  const end = footer && <TurnFooter footer={footer} again={actions.again} />;
  if (entry.role === 'card') return <KiCard entry={entry} waiting={waiting} footer={end} />;
  if (entry.role === 'sources')
    return (
      <li>
        <KiSources sources={entry.sources} />
      </li>
    );
  const row = (shown: AiThreadRow) => (
    <KiRow
      key={shown.key}
      row={shown}
      entries={messages}
      thread={thread}
      opened={opened}
      onToggle={onToggle}
    />
  );
  // A card of checks starts open; toggling it marks it closed.
  if (entry.role === 'checks')
    return (
      <KiChecks rows={entry.rows} open={!opened.has(entry.key)} onToggle={() => onToggle(entry.key)}>
        {entry.rows.map(row)}
      </KiChecks>
    );
  if (!isMessage(entry)) return row(entry);
  const streaming = entry.role === 'assistant' && entry.status === 'streaming';
  return (
    <KiMessage
      organizationId={thread.organizationId}
      message={entry}
      // Only the answer they concern gets them, so a finished answer keeps its render while another streams.
      step={streaming ? runningStep(messages, entry.key) : null}
      explanation={
        entry.role === 'assistant' && entry.failure !== null && !streaming
          ? failureExplanation(messages, { key: entry.key, failure: entry.failure })
          : null
      }
      stop={streaming && actions.stop?.key === entry.key ? actions.stop : null}
      onResend={actions.resend?.key === entry.key ? actions.resend.onResend : null}
      footer={end}
    />
  );
}

/** The opener of a tool row, marked with its row's key (KiToolRow). */
const OPENER = 'data-row-opener';

/**
 * A second read of a turn folds the first into the card of checks, which draws the first row anew. When
 * focus was on that row's opener and went with it, the new opener of the same row takes it; focus anywhere
 * else stays where it is.
 */
function useOpenerFocus(
  listRef: React.RefObject<HTMLOListElement | null>,
  entries: readonly unknown[],
): Pick<React.HTMLAttributes<HTMLOListElement>, 'onFocus' | 'onBlur'> {
  'use memo';
  const focused = useRef<{ key: string; opener: HTMLElement } | null>(null);
  useLayoutEffect(() => {
    const last = focused.current;
    if (!last || last.opener.isConnected || document.activeElement !== document.body) return;
    const opener = listRef.current?.querySelector(`[${OPENER}="${CSS.escape(last.key)}"]`);
    if (opener instanceof HTMLElement) opener.focus();
  }, [listRef, entries]);
  return {
    onFocus: (event) => {
      const opener = event.target instanceof HTMLElement ? event.target.closest(`[${OPENER}]`) : null;
      const key = opener?.getAttribute(OPENER);
      focused.current = opener instanceof HTMLElement && key ? { key, opener } : null;
    },
    onBlur: (event) => {
      // Focus that leaves for another control, or for nothing while its opener stays, is the person's own move.
      const last = focused.current;
      if (event.relatedTarget) focused.current = null;
      else
        queueMicrotask(() => {
          if (last?.opener.isConnected && focused.current === last) focused.current = null;
        });
    },
  };
}

/**
 * The thread's entries, virtualized: only those in and near the view render
 * (use-virtual-timeline.ts). Older history pages in while the person scrolls
 * up, with nothing busy in the chat (brief non-negotiables 1, 5 and 6).
 */
export function KiTimeline({
  messages,
  actions,
  waiting,
  thread,
  unconfirmed,
  onNearTop,
}: {
  messages: readonly TimelineEntry[];
  actions: AnswerActions;
  waiting: WaitingCard;
  /** The thread the timeline shows; `running` while a turn of this page runs in it. */
  thread: { organizationId: string; threadId: string; running: boolean; onAnswer: (text: string) => void };
  /** The last known content, shown while a fresh read runs. */
  unconfirmed: boolean;
  /** Reads the page of history before the oldest entry shown; null while there is none or one is on its way. */
  onNearTop: (() => void) | null;
}): React.JSX.Element {
  'use memo';
  const { shown: entries, footers } = turnFooters(timelineEntries(messages), finalWholeAnswer(messages));
  // The opened tool rows outlive their render: a row scrolled out of view and back stays open.
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (key: string): void =>
    setOpened((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const { listRef, start, end, before, after } = useVirtualTimeline({
    keys: entries.map((entry) => entry.key),
    threadId: thread.threadId,
    onNearTop,
  });
  const keepOpenerFocus = useOpenerFocus(listRef, entries);
  return (
    <ol
      ref={listRef}
      aria-label="Verlauf"
      className="flex flex-col gap-6 md:gap-7"
      style={{ paddingTop: before, paddingBottom: after }}
      {...keepOpenerFocus}
      {...unconfirmedMarker(unconfirmed)}
    >
      {entries.slice(start, end).map((entry) => (
        <KiEntry
          key={entry.key}
          entry={entry}
          footer={footers.get(entry.key)}
          messages={messages}
          actions={actions}
          waiting={waiting}
          thread={thread}
          opened={opened}
          onToggle={toggle}
        />
      ))}
    </ol>
  );
}
