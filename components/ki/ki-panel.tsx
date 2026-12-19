'use client';

import { MessageSquare } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { ChatConversation } from '@/components/shared/chat-page';
import { ChatPrompt } from '@/components/shared/chat-message';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useWallClockTick } from '@/hooks/use-wall-clock-tick';
import { readDraft, subscribeDrafts } from '@/lib/ai/chat-drafts';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { AI_SUBJECT_TASKS, type AiSubject } from '@/lib/ai/subject';
import { type AiThreadWindow, kiThreadHref } from '@/lib/ai/thread-types';
import type { OrgRole } from '@/lib/roles';
import { KiIntro, useKiConversation } from './ki-chat';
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

const NO_THREADS = { threads: [], hasMore: false, total: 0 };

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
  const now = useWallClockTick(60_000);
  return (
    <KiIntro role={role} now={now}>
      {!typed.trim() && <ChatPrompt kind="task" label={AI_SUBJECT_TASKS[subject.kind].task} onAsk={onAsk} />}
    </KiIntro>
  );
}

function KiPanelChat({
  organizationId,
  userId,
  role,
  subject,
  kept,
  onKeep,
  header,
}: KiPanelChatProps & { header: React.ReactElement }): React.JSX.Element {
  'use memo';
  const chat = useKiChat({
    organizationId,
    userId,
    initialThreadId: kept?.threadId ?? null,
    initialThreads: NO_THREADS,
    initialWindow: kept?.window ?? null,
    subject,
  });
  const { views, threadId, show, turn } = chat;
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
  const conversation = useKiConversation(
    organizationId,
    chat,
    <KiPanelStart
      role={role}
      subject={subject}
      draft={turn.draft}
      onAsk={() => turn.send(AI_SUBJECT_TASKS[subject.kind].task, turn.draft, [])}
    />,
  );
  return <ChatConversation {...conversation} panelHeader={header} width="narrow" />;
}

export function KiPanel({
  open,
  onOpenChange,
  ...chat
}: KiPanelChatProps & { open: boolean; onOpenChange: (open: boolean) => void }): React.JSX.Element {
  'use memo';
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent size="panel">
        <KiPanelChat
          {...chat}
          header={
            <SheetHeader className="space-y-1 border-b p-4 pr-12 text-left">
              <SheetTitle>{AI_PRODUCT_NAME}</SheetTitle>
              <SheetDescription>{AI_SUBJECT_TASKS[chat.subject.kind].about}</SheetDescription>
              {/* The page stays in the router's cache: it comes back with its panel closed. */}
              {chat.kept && (
                <Button variant="link" className="self-start" asChild>
                  <Link href={kiThreadHref(chat.kept.threadId)} onClick={() => onOpenChange(false)}>
                    <MessageSquare />
                    Im Chat weiterschreiben
                  </Link>
                </Button>
              )}
            </SheetHeader>
          }
        />
      </SheetContent>
    </Sheet>
  );
}
