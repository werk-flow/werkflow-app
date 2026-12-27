import { ArrowLeft, Brain, ChevronRight, History, SquarePen } from 'lucide-react';
import Link from 'next/link';
import {
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
  useId,
} from 'react';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { RegionContent, type RegionState } from '@/components/shared/section';
import { SectionTitle } from '@/components/shared/section-title';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const column = 'mx-auto w-full min-w-0 max-w-180 2xl:max-w-190';
const disclaimerLine = 'text-center text-xs text-muted-foreground';

type ConversationProps = {
  start: boolean;
  /**
   * The line that the assistant can be wrong. The desktop shows it under the composer. The phone shows it
   * after the last reply, because under the composer it would collide with the clock button; a phone's new
   * chat leaves it out.
   */
  disclaimer?: ReactNode;
  conversation: RegionState;
  composer: ReactElement;
};

/** The phone's „Letzte Chats“, which the history button brings into view. */
const RECENT_CHATS_ID = 'letzte-chats';

/** The timeline measures its nearest PageBody. Keep the composer mounted outside that scroll region. */
export function ChatConversation({
  start,
  disclaimer,
  conversation,
  composer,
  recent,
  recentAction,
  recentRef,
  panelHeader,
  width,
}: ConversationProps &
  (
    | {
        recent?: ReactElement;
        recentAction?: ReactNode;
        recentRef?: Ref<HTMLElement>;
        panelHeader?: never;
        width?: never;
      }
    | { panelHeader: ReactElement; recent?: never; recentAction?: never; recentRef?: never; width: 'narrow' }
  )) {
  const body = (
    // The timeline anchors the whole thread, including the phone's trailing disclaimer.
    // Native anchoring would move scrollTop during reflow just like a reader's scroll.
    <PageBody className={cn('flex flex-col sm:py-4 md:px-8 2xl:px-10', !start && '[overflow-anchor:none]')}>
      <div className={cn(column, 'shrink-0 space-y-4', start && 'md:mt-auto md:pb-2')}>
        <RegionContent state={conversation} />
        {!start && disclaimer && <div className={cn(disclaimerLine, 'md:hidden')}>{disclaimer}</div>}
      </div>
      {start && recent && (
        <section
          ref={recentRef}
          id={RECENT_CHATS_ID}
          tabIndex={-1}
          aria-labelledby={`${RECENT_CHATS_ID}-titel`}
          data-pattern-region="chats"
          // Keep the heading at the same height with or without the taller „Alle“ button.
          className={cn('space-y-1 md:hidden', recentAction ? 'mt-4.5' : 'mt-7.5')}
        >
          <div className="flex items-center justify-between gap-2">
            <SectionTitle as="h2" id={`${RECENT_CHATS_ID}-titel`} className="text-foreground">
              Letzte Chats
            </SectionTitle>
            {recentAction}
          </div>
          {recent}
        </section>
      )}
    </PageBody>
  );
  const editor = (
    <div
      data-pattern-region="composer"
      className="max-h-2/3 shrink-0 overflow-y-auto bg-background px-3 pt-2 pb-3 max-md:border-t sm:px-6 sm:[scrollbar-gutter:stable] md:px-8 md:pt-2 md:pb-3.5 2xl:px-10"
    >
      <div className={column}>
        {composer}
        {disclaimer && <div className={cn(disclaimerLine, 'mt-2 max-md:hidden')}>{disclaimer}</div>}
      </div>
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
  | (ConversationProps & {
      /** The start shows it in its header and, on the phone, under „Letzte Chats“; an open chat leaves its header to the chat. */
      memory: { href: string; label: string };
      /** Beside the desktop column's heading: what searches the chats. */
      search?: ReactNode;
    } & (
        | {
            kind: 'loading';
            /** Where „Neuer Chat“ leads while the page loads: it has no chat to leave yet. */
            newChat: string;
          }
        | {
            kind: 'ready';
            chats: RegionState;
            /** The phone's start lists these under „Letzte Chats“; the desktop column lists `chats`. */
            recentChats?: RegionState;
            /**
             * The person's chats in all and what shows every one on the phone's start: its history button,
             * and „Alle N“ while `recentChats` holds fewer than `count`.
             */
            history?: {
              count: number;
              complete: boolean;
              /** Shows every chat and moves focus to the phone's „Letzte Chats“ (`recentRef`). */
              onShowAll: () => void;
              recentRef: RefObject<HTMLElement | null>;
            };
            onNew: () => void;
            /** Beside an open chat's title on the desktop: when the chat began, such as „Heute, 09:38“. */
            began?: string | null;
          }
      ))
);

/**
 * A chat in the list: on the desktop a tinted row on the column, on the phone a row with its chevron, divided
 * from the next (`historyDivider`). The column, the group labels and „Neuer Chat“ share the rows' inset.
 * The phone never shows the open chat's row: it lists chats only on the start page.
 */
const historyRow = 'flex min-h-13 items-start gap-3 px-0 py-3 md:min-h-0 md:rounded-md md:px-3 md:py-2.5';

/** On the phone, a line under each chat and each group of chats, none under the last. */
const historyDivider = 'max-md:border-b last:border-b-0';

/** A column on the desktop; on the phone a block, so its gap draws nothing. */
const historyColumn = 'flex-col md:flex';

type HistoryLinkProps = Pick<
  ComponentProps<typeof Link>,
  'href' | 'onPointerDown' | 'onClick' | 'onFocus' | 'onPointerMove' | 'onPointerLeave'
> & {
  threadId: string;
  title: string;
  /** Beside the title: the time today, the day this week, else the date (lib/ui/chat-history.ts). */
  when: { label: string; dateTime: string };
  /** The last message with words, on one line; none before a message has any. */
  preview: string | null;
  /** A change in the chat waits for the person to confirm it. */
  waiting: boolean;
  current: boolean;
};

/**
 * The link's name is the title, and its time, line and „Wartet auf dich“ describe it. The full title stays
 * reachable as its tooltip when its line ends in an ellipsis.
 */
export function ChatHistoryLink({
  threadId,
  title,
  when,
  preview,
  waiting,
  current,
  ...events
}: HistoryLinkProps) {
  const id = useId();
  const described = [`${id}-when`, preview && `${id}-preview`, waiting && `${id}-waiting`].filter(Boolean);
  return (
    <ListRow
      variant="plain"
      interactive
      asChild
      data-slot="chat-history-row"
      className={cn(historyRow, current && 'bg-accent')}
    >
      <Link
        {...events}
        prefetch={false}
        data-thread-id={threadId}
        aria-current={current ? 'page' : undefined}
        aria-labelledby={`${id}-title`}
        aria-describedby={described.join(' ')}
        title={title}
      >
        <span className="flex w-full min-w-0 flex-1 flex-col md:gap-0.75">
          <span className="flex min-w-0 items-baseline gap-2">
            <span
              id={`${id}-title`}
              className={cn('min-w-0 flex-1 truncate text-sm font-semibold', !current && 'md:font-medium')}
            >
              {title}
            </span>
            <time
              id={`${id}-when`}
              dateTime={when.dateTime}
              className={cn(
                'shrink-0 text-xs tabular-nums',
                current ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {when.label}
            </time>
          </span>
          {preview && (
            <span
              id={`${id}-preview`}
              className={cn(
                'truncate text-xs leading-snug',
                current ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {preview}
            </span>
          )}
          {waiting && (
            <span id={`${id}-waiting`} className="mt-1 block">
              <StatusPill domain="aiApproval" state="pending">
                Wartet auf dich
              </StatusPill>
            </span>
          )}
        </span>
        <ChevronRight className="mt-3 size-4 shrink-0 text-muted-foreground md:hidden" aria-hidden="true" />
      </Link>
    </ListRow>
  );
}

/** The chats, in `ChatHistoryGroup`s: one list on the phone, labelled groups on the desktop. */
export function ChatHistoryList({ ref, children }: { ref?: Ref<HTMLUListElement>; children: ReactNode }) {
  return (
    <ul ref={ref} className={cn(historyColumn, 'gap-3.5')}>
      {children}
    </ul>
  );
}

/** Chats of one stretch of time under its label: „Heute“, „Diese Woche“, „Älter“. The phone lists them without one. */
export function ChatHistoryGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <li data-slot="chat-history-group" className={cn(historyColumn, historyDivider, 'gap-0.5')}>
      <p className="px-3 pb-1 text-xs font-medium text-muted-foreground max-md:hidden">{label}</p>
      <ul className={cn(historyColumn, 'gap-0.5')}>{children}</ul>
    </li>
  );
}

/** One chat of a `ChatHistoryGroup`, holding its `ChatHistoryLink`. */
export function ChatHistoryItem({ children }: { children: ReactNode }) {
  return <li className={historyDivider}>{children}</li>;
}

/**
 * The skeleton of the chats: a title and its line per row, six on the desktop and four on the phone. As the
 * mockup's `.sk-row.plain`, its lines start at the column's edge, 14 and 12 px high, 56 px apart.
 */
function ChatHistorySkeleton() {
  return (
    <div aria-hidden="true" className={historyColumn}>
      {(
        [
          ['w-2/3', 'w-2/5'],
          ['w-1/2', 'w-3/5'],
          ['w-3/4', 'w-1/3'],
          ['w-3/5', 'w-1/2'],
          ['w-2/3', 'w-1/3'],
          ['w-1/2', 'w-1/2'],
        ] as const
      ).map(([title, line], index) => (
        <ListRow
          key={index}
          variant="plain"
          interactive
          skeleton
          className={cn(historyRow, 'md:px-0 md:py-3', historyDivider, index > 3 && 'max-md:hidden')}
        >
          <span className="flex w-full flex-1 flex-col gap-1.5">
            <Skeleton className={cn('h-3.5', title)} />
            <Skeleton className={cn('h-3', line)} />
          </span>
        </ListRow>
      ))}
    </div>
  );
}

function ChatHeader(props: Exclude<ChatPageProps, { kind: 'notice' }>) {
  const history = props.kind === 'ready' && props.start && props.history;
  const open = props.kind === 'ready' && !props.start;
  return (
    <div
      className={cn(
        'relative flex shrink-0 items-center max-md:border-b [&>header]:min-w-0 [&>header]:flex-1 max-md:[&>header]:border-0',
        // The title stops before „Neuer Chat“, which stands left of the shell's actions.
        open && 'max-md:pr-12',
      )}
    >
      {open && (
        <Button
          type="button"
          className="ml-1 md:hidden"
          size="icon"
          variant="ghost"
          label="Alle Chats"
          onClick={props.onNew}
        >
          <ArrowLeft className="size-5.5" />
        </Button>
      )}
      <PageHeader
        pattern="chat-page"
        title={
          <span className="block truncate md:text-base" title={props.title}>
            {props.title}
          </span>
        }
        badges={
          props.kind === 'ready' &&
          !props.start &&
          props.began && (
            <span className="shrink-0 text-xs text-muted-foreground max-md:hidden">{props.began}</span>
          )
        }
        actions={
          props.start && (
            <Button variant="ghost" asChild>
              <Link href={props.memory.href}>
                <Brain />
                {props.memory.label}
              </Link>
            </Button>
          )
        }
      />
      {/* Beside the phone's search and report, as the record header's phone actions: the start's title is short. */}
      {history && history.count > 0 && (
        <Button
          type="button"
          className="absolute top-1 right-[calc(var(--shell-actions)+--spacing(4))] z-10 md:hidden"
          size="icon"
          variant="ghost"
          label="Alle Chats"
          onClick={history.onShowAll}
        >
          <History className="size-5.5" />
        </Button>
      )}
      {/* An open chat's phone header ends with „Neuer Chat“, as the ki-chat mockup draws it. */}
      {open && (
        <Button
          type="button"
          // Without the app shell's actions, as on Grundlagen, it stands at the edge.
          className="absolute top-1 right-[calc(var(--shell-actions,0px)+--spacing(4))] z-10 md:hidden"
          size="icon"
          variant="ghost"
          label="Neuer Chat"
          onClick={props.onNew}
        >
          <SquarePen className="size-5.5" />
        </Button>
      )}
    </div>
  );
}

const newChat = (
  <>
    <SquarePen className="text-primary-text" />
    Neuer Chat
  </>
);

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
  const chats = ready ? <RegionContent state={props.chats} /> : <ChatHistorySkeleton />;
  const recent = ready && props.recentChats ? <RegionContent state={props.recentChats} /> : chats;
  const history = ready && props.history;
  return (
    <PageShell pattern="chat-page" className="flex-row bg-background">
      <aside
        data-pattern-region="chats"
        aria-label="Chats"
        className="hidden w-68 shrink-0 flex-col gap-1 border-r px-2.5 pt-3.5 pb-2.5 md:flex 2xl:w-76 2xl:px-3 2xl:pt-4.5"
      >
        <div className="flex items-center justify-between">
          <SectionTitle as="h2" className="min-h-9 px-3 text-foreground">
            Chats
          </SectionTitle>
          {props.search}
        </div>
        {ready ? (
          <Button
            type="button"
            variant={props.start ? 'selected' : 'ghost'}
            className="mb-1.5 justify-start"
            onClick={props.onNew}
          >
            {newChat}
          </Button>
        ) : (
          <Button asChild variant={props.start ? 'selected' : 'ghost'} className="mb-1.5 justify-start">
            <Link href={props.newChat}>{newChat}</Link>
          </Button>
        )}
        <div className="min-h-0 overflow-y-auto">{chats}</div>
      </aside>
      <div data-pattern-region="conversation" className="flex min-w-0 flex-1 flex-col">
        <ChatHeader {...props} />
        <ChatConversation
          start={props.start}
          disclaimer={props.disclaimer}
          conversation={props.conversation}
          composer={props.composer}
          recentRef={history ? history.recentRef : null}
          recentAction={
            history &&
            !history.complete && (
              <Button type="button" variant="link" className="pr-0" onClick={history.onShowAll}>
                Alle {history.count}
              </Button>
            )
          }
          recent={
            <>
              {recent}
              <Button asChild variant="link">
                <Link href={props.memory.href}>
                  <Brain />
                  {props.memory.label}
                </Link>
              </Button>
            </>
          }
        />
      </div>
    </PageShell>
  );
}
