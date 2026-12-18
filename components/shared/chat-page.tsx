import { ArrowLeft, Brain, ChevronRight, SquarePen } from 'lucide-react';
import Link from 'next/link';
import type { ComponentProps, ReactElement } from 'react';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RegionContent, type RegionState } from '@/components/shared/section';
import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { ListRow } from '@/components/ui/list-row';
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
  panelHeader,
  width,
}: ConversationProps &
  (
    | { recent?: ReactElement; panelHeader?: never; width?: never }
    | { panelHeader: ReactElement; recent?: never; width: 'narrow' }
  )) {
  const body = (
    <PageBody className="flex flex-col sm:py-4 md:px-8 2xl:px-10">
      <div className={cn(column, 'shrink-0 space-y-4', start && 'md:mt-auto md:pb-2')}>
        <RegionContent state={conversation} />
      </div>
      {start && recent && (
        <div data-pattern-region="chats" className="mt-3 space-y-1 md:hidden">
          <SectionTitle as="h2" className="text-foreground">
            Letzte Chats
          </SectionTitle>
          {recent}
        </div>
      )}
    </PageBody>
  );
  const editor = (
    <div
      data-pattern-region="composer"
      className="max-h-2/3 shrink-0 overflow-y-auto bg-background px-3 pt-2 pb-3 max-md:border-t sm:px-6 sm:[scrollbar-gutter:stable] md:px-8 md:pt-2 md:pb-3.5 2xl:px-10"
    >
      <div className={column}>{composer}</div>
    </div>
  );
  if (panelHeader)
    return (
      <div
        data-pattern="chat-panel"
        className={cn('flex h-full min-h-0 flex-col', width === 'narrow' && 'narrow-column')}
      >
        <div data-pattern-region="header" className="shrink-0">
          {panelHeader}
        </div>
        <div data-pattern-region="conversation" className="flex min-h-0 flex-1 flex-col">
          {body}
        </div>
        {editor}
      </div>
    );
  return (
    <>
      {body}
      {editor}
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

const historyRow =
  'flex min-h-11 items-center gap-2 px-0 py-2.5 text-sm md:min-h-10 md:rounded-md md:px-3 md:text-action';

type HistoryLinkProps = Pick<
  ComponentProps<typeof Link>,
  'href' | 'onPointerDown' | 'onClick' | 'onFocus' | 'onPointerMove' | 'onPointerLeave'
> & {
  threadId: string;
  title: string;
  current: boolean;
};

/** The link keeps the full title as its accessible name when the visible line ends in an ellipsis. */
export function ChatHistoryLink({ threadId, title, current, ...events }: HistoryLinkProps) {
  return (
    <ListRow
      variant="plain"
      interactive
      asChild
      className={cn(historyRow, current ? 'bg-accent font-semibold' : 'font-medium')}
    >
      <Link
        {...events}
        prefetch={false}
        data-thread-id={threadId}
        aria-current={current ? 'page' : undefined}
        aria-label={title}
        title={title}
      >
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground md:hidden" aria-hidden="true" />
      </Link>
    </ListRow>
  );
}

function ChatHistorySkeleton() {
  return (
    <div aria-hidden="true" className="space-y-1">
      {['w-28', 'w-3/4', 'w-2/3', 'w-4/5'].map((width) => (
        <ListRow key={width} variant="plain" interactive skeleton className={historyRow}>
          <Skeleton className={cn('h-5', width)} />
        </ListRow>
      ))}
    </div>
  );
}

function ChatHeader(props: Exclude<ChatPageProps, { kind: 'notice' }>) {
  return (
    <div className="flex shrink-0 items-center max-md:border-b [&>header]:min-w-0 [&>header]:flex-1 max-md:[&>header]:border-0">
      {props.kind === 'ready' && !props.start && (
        <Button
          type="button"
          className="ml-1 md:hidden"
          size="icon-touch"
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
