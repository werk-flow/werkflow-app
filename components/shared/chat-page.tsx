import { ArrowLeft, Brain, SquarePen } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement } from 'react';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RegionContent, type RegionState } from '@/components/shared/section';
import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const column = 'mx-auto w-full min-w-0 max-w-180 2xl:max-w-190';

type ConversationProps = {
  start: boolean;
  conversation: RegionState;
  composer: ReactElement;
};

/** The timeline measures its nearest PageBody. Keep the composer mounted outside that scroll region. */
export function ChatConversation({
  start,
  conversation,
  composer,
  recent,
}: ConversationProps & { recent?: ReactElement }) {
  return (
    <>
      <PageBody className="flex flex-col sm:py-4 md:px-8 2xl:px-10">
        <div className={cn(column, 'shrink-0 space-y-4', start && 'md:mt-auto md:pb-2')}>
          <RegionContent state={conversation} />
        </div>
        {start && recent && (
          <div data-pattern-region="chats" className="mt-6 space-y-2 md:hidden">
            <SectionTitle as="h2" className="text-foreground">
              Letzte Chats
            </SectionTitle>
            {recent}
          </div>
        )}
      </PageBody>
      <div
        data-pattern-region="composer"
        className="max-h-2/3 shrink-0 overflow-y-auto bg-background px-3 pt-2.5 pb-4 max-md:border-t sm:px-6 md:px-8 md:pt-2 md:pb-3.5 2xl:px-10"
      >
        <div className={column}>{composer}</div>
      </div>
    </>
  );
}

type ChatPageProps = { title: string } & (
  | { kind: 'notice'; state: RegionState }
  | (ConversationProps &
      (
        | { kind: 'loading' }
        | { kind: 'ready'; chats: RegionState; onNew: () => void; memory: { href: string; label: string } }
      ))
);

function ChatHistorySkeleton() {
  return (
    <div aria-hidden="true" className="space-y-5 px-3 py-2">
      <Skeleton className="h-5 w-28" />
      <Skeleton className="h-5 w-3/4" />
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-5 w-4/5" />
    </div>
  );
}

function ChatHeader(props: Exclude<ChatPageProps, { kind: 'notice' }>) {
  return (
    <div className="flex shrink-0 items-center [&>header]:min-w-0 [&>header]:flex-1">
      {props.kind === 'ready' && !props.start && (
        <Button
          type="button"
          className="ml-1 size-11 md:hidden"
          size="icon"
          variant="ghost"
          label="Alle Chats"
          onClick={props.onNew}
        >
          <ArrowLeft />
        </Button>
      )}
      <PageHeader
        pattern="chat-page"
        title={
          <span className="block truncate md:text-base" title={props.title}>
            {props.title}
          </span>
        }
        actions={
          props.kind === 'ready' ? (
            <Button variant="ghost" asChild>
              <Link href={props.memory.href}>
                <Brain />
                {props.memory.label}
              </Link>
            </Button>
          ) : (
            <Skeleton className="h-9 w-44" />
          )
        }
      />
    </div>
  );
}

/** Desktop keeps history beside the chat. On phones the back action returns to history on the start page. */
export function ChatPage(props: ChatPageProps) {
  if (props.kind === 'notice')
    return (
      <PageShell pattern="chat-page">
        <PageHeader pattern="chat-page" title={props.title} />
        <PageBody maxWidth="content">
          <RegionContent state={props.state} />
        </PageBody>
      </PageShell>
    );
  const ready = props.kind === 'ready';
  const recent = ready ? <RegionContent state={props.chats} /> : <ChatHistorySkeleton />;
  return (
    <PageShell pattern="chat-page" className="flex-row bg-background">
      <aside
        data-pattern-region="chats"
        aria-label="Chats"
        className="hidden w-68 shrink-0 flex-col gap-1 border-r px-2.5 pt-3.5 pb-2.5 md:flex 2xl:w-76 2xl:px-3 2xl:pt-4.5"
      >
        <SectionTitle as="h2" className="min-h-9 px-3 text-foreground">
          Chats
        </SectionTitle>
        {ready ? (
          <Button
            type="button"
            variant={props.start ? 'selected' : 'ghost'}
            className="mb-1.5 justify-start"
            onClick={props.onNew}
          >
            <SquarePen className="text-primary-text" />
            Neuer Chat
          </Button>
        ) : (
          <Skeleton className="mb-1.5 h-9" />
        )}
        <div className="min-h-0 overflow-y-auto">{recent}</div>
      </aside>
      <div data-pattern-region="conversation" className="flex min-w-0 flex-1 flex-col">
        <ChatHeader {...props} />
        <ChatConversation
          start={props.start}
          conversation={props.conversation}
          composer={props.composer}
          recent={
            <>
              {recent}
              {ready && (
                <Button asChild variant="link">
                  <Link href={props.memory.href}>
                    <Brain />
                    {props.memory.label}
                  </Link>
                </Button>
              )}
            </>
          }
        />
      </div>
    </PageShell>
  );
}
