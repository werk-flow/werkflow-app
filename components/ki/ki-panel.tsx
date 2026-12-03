'use client';

import { MessageSquare } from 'lucide-react';
import Link from 'next/link';
import { useEffect } from 'react';

import { PageBody } from '@/components/shared/page-shell';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { AI_SUBJECT_TASKS, type AiSubject } from '@/lib/ai/subject';
import type { AiThreadWindow } from '@/lib/ai/thread-types';
import { KiIntro, KiThread } from './ki-chat';
import { KiComposer } from './ki-composer';
import { kiThreadHref } from './ki-thread-list';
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
  subject: AiSubject;
  kept: KiPanelKept | null;
  onKeep: (kept: KiPanelKept) => void;
};

const NO_THREADS = { threads: [], hasMore: false };

/** First contact says that this is AI (B20), and offers the page's task. */
function KiPanelStart({ subject, onAsk }: { subject: AiSubject; onAsk: () => void }): React.JSX.Element {
  'use memo';
  return (
    <div className="space-y-4">
      <KiIntro />
      <Button variant="outline" className="h-auto whitespace-normal text-left" onClick={onAsk}>
        {AI_SUBJECT_TASKS[subject.kind].task}
      </Button>
    </div>
  );
}

function KiPanelChat({ organizationId, userId, subject, kept, onKeep }: KiPanelChatProps): React.JSX.Element {
  'use memo';
  const { views, readWindow, threadId, show, turn, draft, error } = useKiChat({
    organizationId,
    userId,
    initialThreadId: kept?.threadId ?? null,
    initialThreads: NO_THREADS,
    initialWindow: kept?.window ?? null,
    subject,
  });
  // A reopened panel shows what it last showed at once; joining the thread's live channel reads
  // what came since. A thread whose first message is not saved yet is not kept: its message goes
  // back into the draft (use-ki-chat.ts, `restoreUnsent`).
  const shown = threadId ? views[threadId]?.window : undefined;
  useEffect(() => {
    if (threadId && shown) onKeep({ threadId, window: shown });
  }, [threadId, shown, onKeep]);
  const live = turn.live?.threadId === threadId ? turn.live : null;
  const ask = (text: string): void => turn.send(text, draft, [], true);
  return (
    <>
      <PageBody>
        <div className="space-y-6">
          {threadId === null ? (
            <KiPanelStart subject={subject} onAsk={() => ask(AI_SUBJECT_TASKS[subject.kind].task)} />
          ) : (
            <KiThread
              organizationId={organizationId}
              threadId={threadId}
              view={views[threadId]}
              live={live}
              onRetry={show}
              onLoadOlder={readWindow}
              onAnswer={ask}
            />
          )}
        </div>
      </PageBody>
      <KiComposer
        organizationId={organizationId}
        draft={draft}
        running={live !== null}
        stopping={turn.live !== null && turn.live.stoppedAt !== null}
        error={error}
        onSend={turn.send}
        onStop={turn.stop}
      />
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
          {chat.kept && (
            <Button variant="link" className="h-auto self-start p-0" asChild>
              <Link href={kiThreadHref(chat.kept.threadId)}>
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
