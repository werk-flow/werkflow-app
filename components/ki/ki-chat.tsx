'use client';

import { ArrowLeft, Sparkles, SquarePen } from 'lucide-react';
import { useState } from 'react';

import { KiTimelineSkeleton } from '@/components/loading-states/ki-timeline-skeleton';
import { PageBody } from '@/components/shared/page-shell';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { SectionError } from '@/components/ui/section-error';
import { TextLink } from '@/components/ui/text-link';
import { usePendingTask } from '@/hooks/use-server-action';
import { useWallClockTick } from '@/hooks/use-wall-clock-tick';
import { AI_MEMORY_PAGE_TITLE, AI_PRODUCT_NAME } from '@/lib/ai/name';
import type { AiThreadRow, AiThreadWindow, AiToolRow } from '@/lib/ai/thread-types';
import type { OrgRole } from '@/lib/roles';
import { KI_FIRST_CONTACT } from '@/lib/ui/ki-first-contact';
import { waitingApprovals } from '@/lib/ui/ki-rows';
import { KiApprovalCard } from './ki-approval-card';
import { KiComposer } from './ki-composer';
import { KiThreadList } from './ki-thread-list';
import { KiTimeline, type TimelineEntry } from './ki-timeline';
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
export function KiIntro({ role }: { role: OrgRole }): React.JSX.Element {
  'use memo';
  return (
    <div className="space-y-2">
      <Sparkles className="size-6 text-muted-foreground" />
      <p className="font-medium">Hallo, ich bin {AI_PRODUCT_NAME}.</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        {KI_FIRST_CONTACT[role].map((sentence) => (
          <li key={sentence}>{sentence}</li>
        ))}
      </ul>
    </div>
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
export function shownMessages(view: ThreadView | undefined, live: LiveTurn | null): readonly TimelineEntry[] {
  const saved: readonly TimelineEntry[] = view?.window?.messages ?? [];
  if (!live) return eachFileOnce(saved);
  const turn = live.started ? [...live.files, live.user, answerMessage(live)] : [...live.files, live.user];
  const keys = new Set(turn.map((message) => message.key));
  // The turn's rows stay: they come saved, from its stream and its live channel.
  return eachFileOnce([...saved.filter((message) => !keys.has(message.key)), ...turn]);
}

function KiThreads({
  list,
  threadId,
  onOpen,
  prefetch,
}: {
  list: ReturnType<typeof useThreadList>;
  threadId: string | null;
  onOpen: (threadId: string | null) => void;
  prefetch: ReturnType<typeof useThreadPrefetch>;
}): React.JSX.Element {
  'use memo';
  return (
    <>
      <KiThreadList
        threads={list.list.threads}
        currentThreadId={threadId}
        hasMore={list.list.hasMore}
        loadingMore={list.loadingMore}
        onOpen={onOpen}
        onLoadMore={list.loadMore}
        onVisible={prefetch.onVisible}
        onIntent={prefetch.onIntent}
        onHidden={prefetch.onHidden}
      />
      {list.failure && <SectionError failure={list.failure} />}
      <TextLink href="/ki/gedaechtnis" className="block text-sm">
        {AI_MEMORY_PAGE_TITLE}
      </TextLink>
    </>
  );
}

export function KiThread({
  organizationId,
  threadId,
  view,
  live,
  onBack,
  onRetry,
  onLoadOlder,
  onAnswer,
}: {
  organizationId: string;
  threadId: string;
  view: ThreadView | undefined;
  live: LiveTurn | null;
  /** „Alle Chats“ on a phone; a panel has none. */
  onBack?: () => void;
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
      {onBack && (
        <Button variant="link" className="md:hidden" onClick={onBack}>
          <ArrowLeft />
          Alle Chats
        </Button>
      )}
      {view?.failed && (
        <SectionError title="Der Chat konnte nicht geladen werden" onRetry={() => onRetry(threadId)}>
          Prüf deine Verbindung und lade ihn noch einmal.
        </SectionError>
      )}
      {view?.window || live ? (
        <KiTimeline
          messages={shownMessages(view, live)}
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
export function KiInput({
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
  children: React.ReactNode;
}): React.JSX.Element {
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
  return (
    <>
      {threadId && card && (
        <div className="shrink-0 border-t bg-background p-4">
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
        </div>
      )}
      <div className="shrink-0" hidden={card !== null}>
        {!card && <ErrorText className="px-4 pt-3">{refused?.message}</ErrorText>}
        {children}
      </div>
    </>
  );
}

export function KiChat(props: {
  organizationId: string;
  userId: string;
  role: OrgRole;
  initialThreadId: string | null;
  initialThreads: ThreadList;
  initialWindow: AiThreadWindow | null;
}): React.JSX.Element {
  'use memo';
  const { list, views, readWindow, known, threadId, show, openThread, turn, error, place } = useKiChat(props);
  const live = turn.live?.threadId === threadId ? turn.live : null;
  const prefetch = useThreadPrefetch(known, readWindow);
  const threads = <KiThreads list={list} threadId={threadId} onOpen={openThread} prefetch={prefetch} />;
  return (
    <div className="flex min-h-0 flex-1">
      <aside
        aria-label="Chats"
        className="hidden w-64 shrink-0 flex-col gap-4 overflow-y-auto border-r p-4 md:flex"
      >
        <Button variant="outline" onClick={() => openThread(null)}>
          <SquarePen />
          Neuer Chat
        </Button>
        {threads}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <PageBody maxWidth="content">
          <div className="space-y-6">
            {threadId === null ? (
              <>
                <KiIntro role={props.role} />
                <div className="space-y-2 md:hidden">{threads}</div>
              </>
            ) : (
              <KiThread
                organizationId={props.organizationId}
                threadId={threadId}
                view={views[threadId]}
                live={live}
                onBack={() => openThread(null)}
                onRetry={show}
                onLoadOlder={readWindow}
                onAnswer={(text) => turn.send(text, turn.draft, [], true)}
              />
            )}
          </div>
        </PageBody>
        <KiInput
          organizationId={props.organizationId}
          threadId={live ? null : threadId}
          entries={threadId ? shownMessages(views[threadId], live) : []}
          onDecided={(id, rows) => {
            for (const row of rows) place(id, row);
          }}
        >
          <KiComposer
            organizationId={props.organizationId}
            draft={turn.draft}
            running={live !== null}
            stopping={turn.live !== null && turn.live.stoppedAt !== null}
            error={error}
            onSend={turn.send}
            onStop={turn.stop}
          />
        </KiInput>
      </div>
    </div>
  );
}
