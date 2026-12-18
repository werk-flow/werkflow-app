'use client';

import { useState } from 'react';

import { ChatMessage } from '@/components/shared/chat-message';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { useWallClockTick } from '@/hooks/use-wall-clock-tick';
import type { AiChatMessage, AiThreadRow, AiToolRow } from '@/lib/ai/thread-types';
import { approvalShownState, questionAnswer, rowRunning, timelineOrder } from '@/lib/ui/ki-rows';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { KiApprovalCard } from './ki-approval-card';
import { KiFileCard } from './ki-file-card';
import { KiQuestion, KiTodoList, KiToolRow } from './ki-rows';
import { useVirtualTimeline } from './use-virtual-timeline';

/** A message in the timeline; `unconfirmed` until the server saved it. */
export type TimelineMessage = AiChatMessage & { unconfirmed?: boolean };

/** An entry of the timeline: a message, or a row of the agent's work. */
export type TimelineEntry = TimelineMessage | AiThreadRow;
export type QuestionRecovery = { key: string; action: React.ReactElement } | null;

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
  recovery,
}: {
  organizationId: string;
  message: TimelineMessage;
  recovery: React.ReactElement | null;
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
  if (message.role === 'user')
    return <ChatMessage kind="user" text={message.text} unconfirmed={message.unconfirmed} />;
  return (
    <ChatMessage
      kind="assistant"
      speaker={AI_PRODUCT_NAME}
      text={message.text}
      writing={message.status === 'streaming'}
      failure={message.failure}
      recovery={recovery}
    />
  );
}

/**
 * A confirm call: while it waits, its card stands in for the composer and
 * the row says so; once decided or expired, the row shows the card with what
 * became of the change.
 */
function KiApprovalRow({
  row,
  approval,
  thread,
}: {
  row: AiToolRow;
  approval: NonNullable<AiToolRow['approval']>;
  thread: { organizationId: string; threadId: string };
}): React.JSX.Element {
  'use memo';
  const waiting = approval.state === 'pending';
  const now = useWallClockTick(60_000, waiting, Date.parse(approval.expiresAt));
  if (approvalShownState(approval, now) !== 'pending')
    return (
      <li>
        <KiApprovalCard rows={[row]} />
      </li>
    );
  return (
    <KiToolRow
      row={row}
      running="waiting"
      organizationId={thread.organizationId}
      threadId={thread.threadId}
      open={false}
      onToggle={() => undefined}
    />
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
  if (row.approval) return <KiApprovalRow row={row} approval={row.approval} thread={thread} />;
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

/**
 * The thread's entries, virtualized: only those in and near the view render
 * (use-virtual-timeline.ts). Older history pages in while the person scrolls
 * up, with nothing busy in the chat (brief non-negotiables 1, 5 and 6).
 */
export function KiTimeline({
  messages,
  recovery,
  thread,
  unconfirmed,
  onNearTop,
}: {
  messages: readonly TimelineEntry[];
  recovery: QuestionRecovery;
  /** The thread the timeline shows; `running` while a turn of this page runs in it. */
  thread: { organizationId: string; threadId: string; running: boolean; onAnswer: (text: string) => void };
  /** The last known content, shown while a fresh read runs. */
  unconfirmed: boolean;
  /** Reads the page of history before the oldest entry shown; null while there is none or one is on its way. */
  onNearTop: (() => void) | null;
}): React.JSX.Element {
  'use memo';
  const entries = timelineOrder(messages);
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
  return (
    <ol
      ref={listRef}
      aria-label="Verlauf"
      className="flex flex-col gap-6 md:gap-7"
      style={{ paddingTop: before, paddingBottom: after }}
      {...unconfirmedMarker(unconfirmed)}
    >
      {entries
        .slice(start, end)
        .map((entry) =>
          isMessage(entry) ? (
            <KiMessage
              key={entry.key}
              organizationId={thread.organizationId}
              message={entry}
              recovery={recovery?.key === entry.key ? recovery.action : null}
            />
          ) : (
            <KiRow
              key={entry.key}
              row={entry}
              entries={messages}
              thread={thread}
              opened={opened}
              onToggle={toggle}
            />
          ),
        )}
    </ol>
  );
}
