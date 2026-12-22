'use client';

import { Building2, CalendarX, CircleParking, Inbox, type LucideIcon } from 'lucide-react';
import { useRef, useState, useSyncExternalStore, type ReactElement } from 'react';

import { KiTimelineSkeleton } from '@/components/loading-states/ki-timeline-skeleton';
import { ChatSearchButton } from '@/components/search/global-search-button';
import { ChatPage } from '@/components/shared/chat-page';
import { ChatStart, ChatStarters } from '@/components/shared/chat-message';
import { ErrorText } from '@/components/ui/error-text';
import { useUserProfile } from '@/components/user/user-profile-context';
import { SectionError } from '@/components/ui/section-error';
import { usePendingTask } from '@/hooks/use-server-action';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useMountedWallClockTick, useWallClockTick } from '@/hooks/use-wall-clock-tick';
import { readDraft, subscribeDrafts } from '@/lib/ai/chat-drafts';
import { AI_MEMORY_PAGE_TITLE } from '@/lib/ai/name';
import type { AiThreadHeading, AiThreadRow, AiThreadWindow, AiToolRow } from '@/lib/ai/thread-types';
import type { OrgRole } from '@/lib/roles';
import { chatBegan } from '@/lib/ui/chat-history';
import { greeting } from '@/lib/ui/greeting';
import { KI_LEAD } from '@/lib/ui/ki-notes';
import { type KiStarter, type KiStarterRead, kiStarterCard } from '@/lib/ui/ki-starters';
import type { ReceiptEdits } from '@/lib/ui/ki-goods-receipt';
import {
  afterSaved,
  answerAgainQuestion,
  commandOf,
  resendableQuestion,
  threadListState,
  waitingApprovals,
} from '@/lib/ui/ki-rows';
import { KiApprovalCard } from './ki-approval-card';
import { KiDisclaimer, focusKiComposer, useKiComposer } from './ki-composer';
import { KiThreadList, useChatHeading } from './ki-thread-list';
import { type AnswerActions, KiTimeline, type TimelineEntry, type WaitingCard } from './ki-timeline';
import { useThreadPrefetch } from './use-thread-prefetch';
import { answerMessage, heldStill, isRunningAnswer, type LiveTurn } from './live-turn';
import { type ThreadList, type ThreadView, useKiChat, type useThreadList } from './use-ki-chat';

/**
 * A new chat greets the person by the Berlin hour (lib/ui/greeting.ts) and names what to ask; the notes
 * of B20 sit behind „Hinweise“ under the composer and on the cards they concern (lib/ui/ki-notes.ts).
 */
export function KiIntro({
  now,
  children,
}: {
  /** The instant the greeting goes by: the page's while it hydrates, then the minute. */
  now: number;
  children?: ReactElement | false;
}): React.JSX.Element {
  'use memo';
  const { profile } = useUserProfile();
  return (
    <ChatStart kind="ready" title={greeting(new Date(now), profile?.firstName ?? null)} lead={KI_LEAD}>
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
function shownMessages(
  view: ThreadView | undefined,
  live: LiveTurn | null,
  held: { commandId: string; at: number } | null,
): readonly TimelineEntry[] {
  const saved: readonly TimelineEntry[] = view?.window?.messages ?? [];
  // A found answer whose stop is on its way holds still, like the page's own; its end shows what was saved.
  if (!live) return eachFileOnce(held ? saved.map((entry) => heldStill(entry, held)) : saved);
  // The answer shows from the send on, so its step and Stopp answer in the first frame.
  const sent = [...live.files, live.user, answerMessage(live)];
  const turn = live.started ? sent : afterSaved(saved, sent);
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
  now,
  limit,
  onOpen,
  prefetch,
}: {
  list: ReturnType<typeof useThreadList>;
  threadId: string | null;
  views: Readonly<Record<string, ThreadView>>;
  runningThreadId: string | null;
  /** The instant the list groups by: the page's while it hydrates, then the minute. */
  now: number;
  /** The newest this many only, without „Ältere Chats laden“: the phone's start. */
  limit: number | null;
  onOpen: (threadId: string | null) => void;
  prefetch: ReturnType<typeof useThreadPrefetch>;
}): React.JSX.Element {
  'use memo';
  const listed = limit === null ? list.list.threads : list.list.threads.slice(0, limit);
  const threads = listed.map((thread) => {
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
        hasMore={limit === null && list.list.hasMore}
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
  actions,
  waiting,
  onRetry,
  onLoadOlder,
  onAnswer,
}: {
  organizationId: string;
  threadId: string;
  view: ThreadView | undefined;
  live: LiveTurn | null;
  entries: readonly TimelineEntry[];
  actions: AnswerActions;
  waiting: WaitingCard;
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
          actions={actions}
          waiting={waiting}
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
 * The card that waits for the person stands below its turn's answer, ready to decide, while no answer is
 * written; the composer stays, and a new message declines the card (start_ai_turn_declining_cards). A
 * decision on its way keeps its card in its own thread, even one that expires meanwhile, busy through a
 * switch to another chat and back, and its failure stays visible: on its card while that waits, else above
 * the composer.
 */
function useKiInput({
  organizationId,
  threadId,
  draft,
  entries,
  onDecided,
  children,
}: {
  organizationId: string;
  threadId: string | null;
  /** The composer's draft, whose text makes sending the view's primary action. */
  draft: string;
  entries: readonly TimelineEntry[];
  onDecided: (threadId: string, rows: AiThreadRow[]) => void;
  children: ReactElement;
}) {
  'use memo';
  // Per thread: the card an approval is on its way for, and the last decision's refusal. Decisions in two
  // chats run side by side; each settles only its own.
  const [held, setHeld] = useState<Readonly<Record<string, { turn: string; rows: AiToolRow[] }>>>({});
  const [notice, setNotice] = useState<Readonly<Record<string, { turn: string; message: string }>>>({});
  // The receipt corrections of waiting cards, by approval: the card unmounts when it scrolls out of view.
  const [receiptEdits, setReceiptEdits] = useState<ReceiptEdits>({});
  const drafting = useSyncExternalStore(
    subscribeDrafts,
    () => readDraft(draft).trim() !== '',
    () => false,
  );
  const expiries = entries.flatMap((entry) =>
    entry.role === 'tool' && entry.approval?.state === 'pending'
      ? [Date.parse(entry.approval.expiresAt)]
      : [],
  );
  const now = useWallClockTick(60_000, expiries.length > 0, Math.max(0, ...expiries));
  const kept = threadId ? held[threadId] : undefined;
  const card = threadId ? (kept ?? waitingApprovals(entries, now)) : null;
  const refused = threadId ? notice[threadId] : undefined;
  const waiting: WaitingCard =
    threadId && card
      ? {
          turn: card.turn,
          keys: new Set(card.rows.map((row) => row.key)),
          card: (
            <KiApprovalCard
              key={card.turn}
              rows={card.rows}
              decide={{
                organizationId,
                threadId,
                failure: refused?.turn === card.turn ? refused.message : null,
                pending: kept !== undefined,
                drafting,
                receiptEdits,
                onReceiptEdit: (approvalId, orderLineId, input) =>
                  setReceiptEdits((all) => ({
                    ...all,
                    [approvalId]: { ...all[approvalId], [orderLineId]: input },
                  })),
                onStart: () => {
                  setNotice((all) => without(all, threadId));
                  setHeld((all) => ({ ...all, [threadId]: { turn: card.turn, rows: card.rows } }));
                },
                onDecided: (rows) => onDecided(threadId, rows),
                onSettled: (message) => {
                  setHeld((all) => without(all, threadId));
                  if (message) setNotice((all) => ({ ...all, [threadId]: { turn: card.turn, message } }));
                },
                onEdit: focusKiComposer,
              }}
            />
          ),
        }
      : null;
  const composer = (
    <>
      {refused?.turn !== card?.turn && <ErrorText>{refused?.message}</ErrorText>}
      {children}
    </>
  );
  // A decision on its way: until its rows return, nothing may ask the turn's question again.
  return { composer, waiting, deciding: kept !== undefined };
}

/** The composer's hint while no chat is open on a desktop's chat page (the mockup's start). */
const START_PLACEHOLDER = 'Frag etwas oder beschreib, was ich vorbereiten soll …';

/**
 * One mounted composer and one timeline, also when a sheet reopens a saved thread. `wideStart`: the chat
 * page on a desktop, whose start names what the chat prepares.
 */
export function useKiConversation(
  organizationId: string,
  role: OrgRole,
  chat: ReturnType<typeof useKiChat>,
  intro: ReactElement,
  wideStart = false,
) {
  'use memo';
  const { threadId, views, turn, error, place, show, readWindow } = chat;
  const live = turn.live?.threadId === threadId ? turn.live : null;
  const view = threadId ? views[threadId] : undefined;
  const entries = shownMessages(view, live, turn.stoppingFound);
  const input = useKiComposer({
    organizationId,
    draft: turn.draft,
    // One answer runs at a time, also one this tab did not send, such as before a reload.
    running:
      live !== null || entries.some((entry) => entry.role === 'assistant' && entry.status === 'streaming'),
    error,
    // An open chat is answered; a new one asks.
    placeholder: threadId !== null ? 'Antworten …' : wideStart ? START_PLACEHOLDER : 'Frag etwas …',
    onSend: turn.send,
  });
  const { composer, waiting, deciding } = useKiInput({
    organizationId,
    threadId: live ? null : threadId,
    draft: turn.draft,
    entries,
    onDecided: (id, rows) => {
      for (const row of rows) place(id, row);
    },
    children: input,
  });
  // Sent again as tapped, so the draft keeps what the person is writing.
  const settled = !turn.live && view?.confirmed && !view.failed;
  const hasOlder = view?.window?.hasOlder ?? false;
  const question = settled && !waiting ? resendableQuestion(entries, hasOlder) : null;
  // A Vorschlag that still waits is declined by the new message, as by any other (start_ai_turn_declining_cards).
  const again = settled && !deciding ? answerAgainQuestion(entries, hasOlder) : null;
  // „Stopp“ under the running answer: the page's own turn, else one it found running in the thread.
  const found = live || threadId === null ? undefined : entries.findLast(isRunningAnswer);
  const actions: AnswerActions = {
    stop: live
      ? { key: `${live.commandId}:assistant`, stopping: live.stoppedAt !== null, onStop: turn.stop }
      : found && threadId !== null
        ? {
            key: found.key,
            stopping: turn.stoppingFound?.commandId === commandOf(found.key),
            onStop: () => turn.stopFound(threadId, commandOf(found.key), found.text.length),
          }
        : null,
    resend: question
      ? { key: question.key, onResend: () => turn.send(question.text, turn.draft, [], true) }
      : null,
    again: again ? { key: again.key, onAgain: () => turn.send(again.text, turn.draft, [], true) } : null,
  };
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
        waiting={waiting}
        actions={actions}
        onRetry={show}
        onLoadOlder={readWindow}
        onAnswer={(text) => turn.send(text, turn.draft, [], true)}
      />
    );
  return {
    start: threadId === null,
    disclaimer: <KiDisclaimer role={role} />,
    conversation: { kind: 'ready' as const, content },
    composer,
  };
}

/** The chats the phone's start lists under „Letzte Chats“ until the person asks for all of them. */
const RECENT_CHATS = 4;

const STARTER_ICONS: Record<KiStarter['kind'], LucideIcon> = {
  ohne_termin: CalendarX,
  anfrage: Inbox,
  geparkt: CircleParking,
  kunde: Building2,
};

export function KiChat(props: {
  organizationId: string;
  userId: string;
  role: OrgRole;
  initialThreadId: string | null;
  initialThreads: ThreadList;
  initialWindow: AiThreadWindow | null;
  /** The opened chat's heading, which the list may not have read (`/ki?chat=<id>`). */
  initialThread: AiThreadHeading | null;
  /** The server's instant of the page: the greeting and the chat list go by it while the page hydrates. */
  renderedAt: string;
  /** The start's questions from the person's own work (lib/ai/starters.ts). */
  starters: KiStarterRead;
}): React.JSX.Element {
  'use memo';
  const chat = useKiChat(props);
  const { list, threadId, openThread, known, readWindow, views, turn } = chat;
  const prefetch = useThreadPrefetch(known, readWindow);
  const now = useMountedWallClockTick(60_000) ?? Date.parse(props.renderedAt);
  const wide = useMediaQuery('(min-width: 48rem)');
  const [allShown, setAllShown] = useState(false);
  const recentRef = useRef<HTMLElement>(null);
  const conversation = useKiConversation(
    props.organizationId,
    props.role,
    chat,
    <KiIntro now={now}>
      {(props.starters.starters.length > 0 || props.starters.failed) && (
        <ChatStarters
          kind="ready"
          failed={props.starters.failed}
          items={props.starters.starters.map((starter) => {
            const card = kiStarterCard(starter, new Date(now));
            return {
              key: starter.kind,
              icon: STARTER_ICONS[starter.kind],
              question: card.question,
              meta: card.meta,
              // Asked as a tapped answer: whatever the person typed stays in the draft.
              onAsk: () => turn.send(card.message, turn.draft, [], true),
            };
          })}
        />
      )}
    </KiIntro>,
    wide,
  );
  const shown = threadId ? views[threadId]?.window : undefined;
  const { title, began } = useChatHeading(list, threadId, shown, openThread);
  const threads = (limit: number | null) => (
    <KiThreads
      list={list}
      threadId={threadId}
      views={views}
      runningThreadId={turn.live?.threadId ?? null}
      now={now}
      limit={limit}
      onOpen={openThread}
      prefetch={prefetch}
    />
  );
  return (
    <ChatPage
      kind="ready"
      title={title}
      began={began ? chatBegan(began, new Date(now)) : null}
      {...conversation}
      memory={{ href: '/ki/gedaechtnis', label: AI_MEMORY_PAGE_TITLE }}
      search={<ChatSearchButton />}
      onNew={() => openThread(null)}
      chats={{ kind: 'ready', content: threads(null) }}
      recentChats={{ kind: 'ready', content: threads(allShown ? null : RECENT_CHATS) }}
      history={{
        count: list.list.total,
        complete: allShown || list.list.total <= RECENT_CHATS,
        onShowAll: () => {
          setAllShown(true);
          recentRef.current?.focus();
        },
        recentRef,
      }}
    />
  );
}
