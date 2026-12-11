'use client';

import { MessageSquare } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { PageBody } from '@/components/shared/page-shell';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { readDraft, subscribeDrafts } from '@/lib/ai/chat-drafts';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { AI_SUBJECT_TASKS, type AiSubject } from '@/lib/ai/subject';
import { type AiThreadWindow, kiThreadHref } from '@/lib/ai/thread-types';
import type { OrgRole } from '@/lib/roles';
import { KiInput, KiIntro, KiThread, shownMessages } from './ki-chat';
import { KiComposer } from './ki-composer';
import { useKiChat } from './use-ki-chat';

// WerkFlow KI as a panel on the page of the object it is about (werk-flow/werkflow-planning#540):
// a side panel on a computer, a full-screen sheet on a phone. It is the chat page's chat: its
// thread continues on `/ki`, while the page keeps its address. Every message names the page's
// object by kind and id (B8). The page's button loads this module on intent (ki-panel-button.tsx).

/** The panel's thread and what it last showed: reopened on the same page, it shows that at once. */
export type KiPanelKept = { threadId: string; window: AiThreadWindow };

type KiPanelChatProps = {
  organizationId: string;
  userId: string;
  role: OrgRole;
  subject: AiSubject;
  kept: KiPanelKept | null;
  onKeep: (kept: KiPanelKept | null) => void;
};

const NO_THREADS = { threads: [], hasMore: false };

/**
 * First contact says that this is AI (B20), and offers the page's task while the
 * draft is empty: a message the person typed, or one a refusal put back, goes from the composer.
 */
function KiPanelStart({
  role,
  subject,
  draft,
  onAsk,
}: {
  role: OrgRole;
  subject: AiSubject;
  draft: string;
  onAsk: () => void;
}): React.JSX.Element {
  'use memo';
  const typed = useSyncExternalStore(
    subscribeDrafts,
    () => readDraft(draft),
    () => '',
  );
  return (
    <div className="space-y-4">
      <KiIntro role={role} />
      {!typed.trim() && (
        <Button variant="outline" className="h-auto whitespace-normal text-left" onClick={onAsk}>
          {AI_SUBJECT_TASKS[subject.kind].task}
        </Button>
      )}
    </div>
  );
}

function KiPanelChat({
  organizationId,
  userId,
  role,
  subject,
  kept,
  onKeep,
}: KiPanelChatProps): React.JSX.Element {
  'use memo';
  const { views, readWindow, threadId, show, turn, error, place } = useKiChat({
    organizationId,
    userId,
    initialThreadId: kept?.threadId ?? null,
    initialThreads: NO_THREADS,
    initialWindow: kept?.window ?? null,
    subject,
  });
  // A reopened panel shows what it last showed at once, marked unconfirmed, and reads the thread
  // again; a thread the person can no longer open leaves the panel and what the page keeps.
  // The thread the panel opened with stays for the mount, so a replayed effect reads it again.
  const [opened] = useState(kept?.threadId ?? null);
  useEffect(() => {
    if (opened) show(opened);
  }, [opened, show]);
  // A thread whose first message is not saved yet is not kept: a message sent from the panel is
  // held, so it comes back into the panel's draft as the same command (use-ki-chat.ts, `restoreUnsent`).
  const shown = threadId ? views[threadId]?.window : undefined;
  useEffect(() => {
    onKeep(threadId && shown ? { threadId, window: shown } : null);
  }, [threadId, shown, onKeep]);
  const live = turn.live?.threadId === threadId ? turn.live : null;
  const { draft } = turn;
  return (
    <>
      <PageBody>
        <div className="space-y-6">
          {threadId === null ? (
            <KiPanelStart
              role={role}
              subject={subject}
              draft={draft}
              onAsk={() => turn.send(AI_SUBJECT_TASKS[subject.kind].task, draft, [])}
            />
          ) : (
            <KiThread
              organizationId={organizationId}
              threadId={threadId}
              view={views[threadId]}
              live={live}
              onRetry={show}
              onLoadOlder={readWindow}
              onAnswer={(text) => turn.send(text, draft, [], true)}
            />
          )}
        </div>
      </PageBody>
      {/* A proposed change waits on its card in place of the composer, as on the chat page. */}
      <KiInput
        organizationId={organizationId}
        threadId={live ? null : threadId}
        entries={threadId ? shownMessages(views[threadId], live) : []}
        onDecided={(id, rows) => {
          for (const row of rows) place(id, row);
        }}
      >
        <KiComposer
          organizationId={organizationId}
          draft={draft}
          running={live !== null}
          stopping={turn.live !== null && turn.live.stoppedAt !== null}
          error={error}
          onSend={turn.send}
          onStop={turn.stop}
        />
      </KiInput>
    </>
  );
}

export function KiPanel({
  open,
  onOpenChange,
  ...chat
}: KiPanelChatProps & { open: boolean; onOpenChange: (open: boolean) => void }): React.JSX.Element {
  'use memo';
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
        <SheetHeader className="gap-1 border-b p-4 pr-12">
          <SheetTitle>{AI_PRODUCT_NAME}</SheetTitle>
          <SheetDescription>{AI_SUBJECT_TASKS[chat.subject.kind].about}</SheetDescription>
          {/* The page stays in the router's cache: it comes back with its panel closed. */}
          {chat.kept && (
            <Button variant="link" className="h-auto self-start p-0" asChild>
              <Link href={kiThreadHref(chat.kept.threadId)} onClick={() => onOpenChange(false)}>
                <MessageSquare />
                Im Chat weiterschreiben
              </Link>
            </Button>
          )}
        </SheetHeader>
        <KiPanelChat {...chat} />
      </SheetContent>
    </Sheet>
  );
}
