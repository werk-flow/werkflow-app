'use client';

import { useState, type ReactElement } from 'react';

import { KiTimelineSkeleton } from '@/components/loading-states/ki-timeline-skeleton';
import { ChatPage } from '@/components/shared/chat-page';
import { ChatStart } from '@/components/shared/chat-message';
import { ErrorText } from '@/components/ui/error-text';
import { SectionError } from '@/components/ui/section-error';
import { usePendingTask } from '@/hooks/use-server-action';
import { useMountedWallClockTick, useWallClockTick } from '@/hooks/use-wall-clock-tick';
import { AI_MEMORY_PAGE_TITLE, AI_PRODUCT_NAME } from '@/lib/ai/name';
import type { AiThreadRow, AiThreadWindow, AiToolRow } from '@/lib/ai/thread-types';
import type { OrgRole } from '@/lib/roles';
import { KI_FIRST_CONTACT } from '@/lib/ui/ki-first-contact';
import { failedQuestion, threadListState, waitingApprovals } from '@/lib/ui/ki-rows';
import { KiApprovalCard } from './ki-approval-card';
import { KiReuseQuestion, useKiComposer } from './ki-composer';
import { KiThreadList } from './ki-thread-list';
import { KiTimeline, type TimelineEntry, type QuestionRecovery } from './ki-timeline';
import { useThreadPrefetch } from './use-thread-prefetch';
import {
  answerMessage,
  type LiveTurn,
  type ThreadList,
  type ThreadView,
  useKiChat,
  type useThreadList,
} from './use-ki-chat';

/** First contact says that this is AI, with the role's notes (B20, lib/ui/ki-first-contact.ts). */
export function KiIntro({
  role,
  children,
}: {
  role: OrgRole;
  children?: ReactElement | false;
}): React.JSX.Element {
  'use memo';
  return (
    <ChatStart kind="ready" title={`Hallo, ich bin ${AI_PRODUCT_NAME}.`} notes={KI_FIRST_CONTACT[role]}>
      {children}
    </ChatStart>
  );
}

/**
 * Each file once, with its latest message: a changed resend of a refused
 * message takes the files it kept from that message (start_ai_turn_with_files),
 * and a page may still hold the earlier card. Unchanged when no file repeats.
 */
function eachFileOnce(messages: readonly TimelineEntry[]): readonly TimelineEntry[] {
  const latest = new Map<string, number>();
  let files = 0;
  for (const [index, message] of messages.entries()) {
    if (message.role !== 'file') continue;
    files += 1;
    latest.set(message.file.fileId, index);
  }
  if (latest.size === files) return messages;
  return messages.filter(
    (message, index) => message.role !== 'file' || latest.get(message.file.fileId) === index,
  );
}

/** The thread's saved entries with the running turn's messages in place of their saved copies. */
function shownMessages(view: ThreadView | undefined, live: LiveTurn | null): readonly TimelineEntry[] {
  const saved: readonly TimelineEntry[] = view?.window?.messages ?? [];
  if (!live) return eachFileOnce(saved);
  const turn = live.started ? [...live.files, live.user, answerMessage(live)] : [...live.files, live.user];
  const keys = new Set(turn.map((message) => message.key));
  // The turn's rows stay: they come saved, from its stream and its live channel.
  return eachFileOnce([...saved.filter((message) => !keys.has(message.key)), ...turn]);
}

/**
 * The chat list. A thread whose rows the page read shows its line and „Wartet auf dich“ from them, as they
 * stand now: an answer that just ended, a card decided or found waiting. A change the list found waiting
 * stops waiting when it expires. A running turn keeps the line it was sent with until it settles.
 */
function KiThreads({
  list,
  threadId,
  views,
  runningThreadId,
  renderedAt,
  onOpen,
  prefetch,
}: {
  list: ReturnType<typeof useThreadList>;
  threadId: string | null;
  views: Readonly<Record<string, ThreadView>>;
  runningThreadId: string | null;
  renderedAt: string;
  onOpen: (threadId: string | null) => void;
  prefetch: ReturnType<typeof useThreadPrefetch>;
}): React.JSX.Element {
  'use memo';
  const now = useMountedWallClockTick(60_000) ?? Date.parse(renderedAt);
  const threads = list.list.threads.map((thread) => {
    // The rows last read stay while a reopened thread reads again, and when that read fails.
    const state = threadListState(views[thread.id]?.window?.messages ?? [], thread.waiting, now);
    // A running turn keeps the line it was sent with; its rows still judge the changes.
    const preview = thread.id === runningThreadId ? thread.preview : (state.preview ?? thread.preview);
    return { ...thread, preview, waiting: state.waiting };
  });
  return (
    <>
      <KiThreadList
        threads={threads}
        currentThreadId={threadId}
        now={now}
        hasMore={list.list.hasMore}
        loadingMore={list.loadingMore}
        onOpen={onOpen}
        onLoadMore={list.loadMore}
        onVisible={prefetch.onVisible}
        onIntent={prefetch.onIntent}
        onHidden={prefetch.onHidden}
      />
      {list.failure && <SectionError failure={list.failure} />}
    </>
  );
}

function KiThread({
  organizationId,
  threadId,
  view,
  live,
  entries,
  recovery,
  onRetry,
  onLoadOlder,
  onAnswer,
}: {
  organizationId: string;
  threadId: string;
  view: ThreadView | undefined;
  live: LiveTurn | null;
  entries: readonly TimelineEntry[];
  recovery: QuestionRecovery;
  onRetry: (threadId: string) => void;
  onLoadOlder: (threadId: string, beforeSequence?: number) => Promise<unknown>;
  onAnswer: (text: string) => void;
}): React.JSX.Element {
  'use memo';
  // Older history pages in without a visible pending state: the entries appear above (brief
  // non-negotiable 1). Each oldest entry asks once: a page that brought nothing older, or a
  // failure, which shows its retry, asks no more.
  const older = usePendingTask();
  const first = view?.window?.messages[0]?.sequence;
  const oldest = `${threadId}:${first}`;
  const [asked, setAsked] = useState<string | null>(null);
  const loadOlder = () => {
    setAsked(oldest);
    void older.run(async () => {
      if ((await onLoadOlder(threadId, first)) !== 'found') setAsked(null);
    });
  };
  const canLoadOlder =
    view?.window?.hasOlder === true && !view.failed && !older.isPending && asked !== oldest;
  return (
    <>
      {view?.failed && (
        <SectionError title="Der Chat konnte nicht geladen werden" onRetry={() => onRetry(threadId)}>
          Prüf deine Verbindung und lade ihn noch einmal.
        </SectionError>
      )}
      {view?.window || live ? (
        <KiTimeline
          messages={entries}
          recovery={recovery}
          thread={{ organizationId, threadId, running: live !== null, onAnswer }}
          unconfirmed={view?.confirmed === false}
          onNearTop={canLoadOlder ? loadOlder : null}
        />
      ) : (
        !view?.failed && <KiTimelineSkeleton />
      )}
    </>
  );
}

/** A record without one thread's entry. */
function without<Entry>(all: Readonly<Record<string, Entry>>, threadId: string): Record<string, Entry> {
  return Object.fromEntries(Object.entries(all).filter(([id]) => id !== threadId));
}

/**
 * The card that waits for the person stands in for the composer while no
 * answer is written; the composer stays mounted with its draft (brief
 * non-negotiable 8) and comes back once the card is decided or expired. A
 * decision on its way keeps its card in its own thread, even one that expires
 * meanwhile, busy through a switch to another chat and back, and its failure
 * stays visible: on the card while it waits, else above the composer.
 */
function useKiInput({
  organizationId,
  threadId,
  entries,
  onDecided,
  children,
}: {
  organizationId: string;
  threadId: string | null;
  entries: readonly TimelineEntry[];
  onDecided: (threadId: string, rows: AiThreadRow[]) => void;
  children: ReactElement;
}) {
  'use memo';
  // Per thread: the card a decision is on its way for, with the button that started it, and the
  // last decision's refusal. Decisions in two chats run side by side; each settles only its own.
  const [held, setHeld] = useState<
    Readonly<Record<string, { turn: string; rows: AiToolRow[]; choice: 'approve' | 'deny' }>>
  >({});
  const [notice, setNotice] = useState<Readonly<Record<string, { turn: string; message: string }>>>({});
  const expiries = entries.flatMap((entry) =>
    entry.role === 'tool' && entry.approval?.state === 'pending'
      ? [Date.parse(entry.approval.expiresAt)]
      : [],
  );
  const now = useWallClockTick(60_000, expiries.length > 0, Math.max(0, ...expiries));
  const kept = threadId ? held[threadId] : undefined;
  const card = threadId ? (kept ?? waitingApprovals(entries, now)) : null;
  const refused = threadId ? notice[threadId] : undefined;
  const composer = (
    <>
      {threadId && card && (
        <KiApprovalCard
          key={card.turn}
          rows={card.rows}
          decide={{
            organizationId,
            threadId,
            failure: refused?.turn === card.turn ? refused.message : null,
            pending: kept?.choice ?? null,
            onStart: (choice) => {
              setNotice((all) => without(all, threadId));
              setHeld((all) => ({ ...all, [threadId]: { turn: card.turn, rows: card.rows, choice } }));
            },
            onDecided: (rows) => onDecided(threadId, rows),
            onSettled: (message) => {
              setHeld((all) => without(all, threadId));
              if (message) setNotice((all) => ({ ...all, [threadId]: { turn: card.turn, message } }));
            },
          }}
        />
      )}
      <div hidden={card !== null}>
        {!card && <ErrorText>{refused?.message}</ErrorText>}
        {children}
      </div>
    </>
  );
  return { composer, blocked: card !== null };
}

/** One mounted composer and one timeline, also when a sheet reopens a saved thread. */
export function useKiConversation(
  organizationId: string,
  chat: ReturnType<typeof useKiChat>,
  intro: ReactElement,
) {
  'use memo';
  const { threadId, views, turn, error, place, show, readWindow } = chat;
  const live = turn.live?.threadId === threadId ? turn.live : null;
  const view = threadId ? views[threadId] : undefined;
  const entries = shownMessages(view, live);
  const { input, hasFiles } = useKiComposer({
    organizationId,
    draft: turn.draft,
    running: live !== null,
    stopping: turn.live !== null && turn.live.stoppedAt !== null,
    error,
    onSend: turn.send,
    onStop: turn.stop,
  });
  const { composer, blocked } = useKiInput({
    organizationId,
    threadId: live ? null : threadId,
    entries,
    onDecided: (id, rows) => {
      for (const row of rows) place(id, row);
    },
    children: input,
  });
  const question =
    !blocked && !turn.live && view?.confirmed && !view.failed && !hasFiles
      ? failedQuestion(entries, view.window?.hasOlder ?? false)
      : null;
  const content =
    threadId === null ? (
      intro
    ) : (
      <KiThread
        organizationId={organizationId}
        threadId={threadId}
        view={view}
        live={live}
        entries={entries}
        recovery={
          question
            ? { key: question.key, action: <KiReuseQuestion draft={turn.draft} text={question.text} /> }
            : null
        }
        onRetry={show}
        onLoadOlder={readWindow}
        onAnswer={(text) => turn.send(text, turn.draft, [], true)}
      />
    );
  return { start: threadId === null, conversation: { kind: 'ready' as const, content }, composer };
}

export function KiChat(props: {
  organizationId: string;
  userId: string;
  role: OrgRole;
  initialThreadId: string | null;
  initialThreads: ThreadList;
  initialWindow: AiThreadWindow | null;
  /** The server's instant of the page (KiThreadList). */
  renderedAt: string;
}): React.JSX.Element {
  'use memo';
  const chat = useKiChat(props);
  const { list, threadId, openThread, known, readWindow, views, turn } = chat;
  const prefetch = useThreadPrefetch(known, readWindow);
  const conversation = useKiConversation(props.organizationId, chat, <KiIntro role={props.role} />);
  const title = list.list.threads.find((thread) => thread.id === threadId)?.title ?? AI_PRODUCT_NAME;
  return (
    <ChatPage
      kind="ready"
      title={title}
      {...conversation}
      memory={{ href: '/ki/gedaechtnis', label: AI_MEMORY_PAGE_TITLE }}
      onNew={() => openThread(null)}
      chats={{
        kind: 'ready',
        content: (
          <KiThreads
            list={list}
            threadId={threadId}
            views={views}
            runningThreadId={turn.live?.threadId ?? null}
            renderedAt={props.renderedAt}
            onOpen={openThread}
            prefetch={prefetch}
          />
        ),
      }}
    />
  );
}
