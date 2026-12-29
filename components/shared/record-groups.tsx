import { type ComponentProps, Fragment, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { ComparisonFacts } from './comparison-facts';
import { SectionTitle } from './section-title';
import { Section, type RegionState } from '@/components/shared/section';
import { KindIcon } from '@/components/ui/kind-icon';
import { Skeleton } from '@/components/ui/skeleton';

import {
  ActionPlaceholder,
  RecordButton,
  type RecordAction,
  type RecordLabel,
  type StepAction,
} from './record-actions';

/** A part that arrives with its own read: it brings its own section, or nothing. */
type Region = { region: ReactElement };
type Group = readonly ({ id: string } & (
  | (ComponentProps<typeof Section> & {
      /** The content is several blocks: they stand apart at one distance. */
      stacked?: true;
      image?: never;
      region?: never;
    })
  /** One private image at the section's width, whole, and never taller than most of the window. */
  | { image: { src: string; alt: string }; region?: never }
  | (Region & { image?: never })
))[];
type ComparisonMode = { original: Group; pane: typeof ComparisonFacts };
export type RecordGroups = {
  main?: Group;
  side?: { afterMain?: Group; afterFacts?: Group };
  continuation?: Group;
  history?: Group;
  /** Keep the history with the folded sections that follow a variable-length work list. */
  groupHistory?: boolean;
} & (
  | { facts?: Group; compareFacts?: never }
  | { facts: Group; compareFacts: ComparisonMode & { mode: 'read' } }
  | {
      facts: Group;
      compareFacts: ComparisonMode & { mode: 'form' };
      /** The embedded form owns the filled action. */
      next?: (RecordStep & { action?: never }) | (LoadingStep & { action?: never }) | Region;
    }
) &
  ({ kind: 'ready'; next?: RecordStep | Region } | { kind: 'loading'; next?: LoadingStep });

/** A section of a record whose content is there. */
export const section = (
  id: string,
  title: string,
  content: ReactNode,
  more: { count?: number; note?: string } = {},
) => ({ id, title, ...more, state: { kind: 'ready', content } }) satisfies Group[number];

type LoadingStep = {
  /** Keep the action below the scroll area on a phone. */
  docked?: boolean;
  action?: RecordLabel;
  title?: string;
  /** The words themselves where they are fixed: unseen, they hold the lines they will take. */
  detail?: boolean | string;
  content?: ReactElement;
  secondary?: readonly RecordLabel[];
};
/**
 * A title and optional detail without an action form the read-only next notice. `content` is what the
 * step works on, such as a form without a header: it brings the filled button, so the step has no `action`.
 */
export type RecordStep =
  | (LoadingStep & { kind: 'loading' })
  | {
      kind?: 'ready';
      title: string;
      detail?: ReactNode;
      content?: ReactNode;
      action?: StepAction;
      secondary?: readonly RecordAction[];
      feedback?: ReactElement;
      docked?: boolean;
    };

export function TextPlaceholder({ width }: { width: 'w-56' | 'w-3/4' }) {
  return (
    <div className="flex h-5 items-center">
      <Skeleton className={cn('h-3.5 max-w-full', width)} />
    </div>
  );
}

export function RecordNextStep({ step }: { step: RecordStep }) {
  const action =
    step.action &&
    (step.kind === 'loading' ? (
      <ActionPlaceholder place="next" item={step.action} />
    ) : (
      <RecordButton place="next" item={step.action} />
    ));
  const ready = step.kind !== 'loading';
  return (
    <div data-pattern-region="next" className="space-y-3 rounded-lg bg-panel p-4 md:px-4.5">
      <div className="flex flex-wrap items-start gap-3.5 md:items-center">
        {step.action &&
          (ready ? <KindIcon action={step.action.icon} /> : <Skeleton className="size-8 rounded-full" />)}
        <div className="min-w-0 flex-1">
          {ready ? (
            <SectionTitle as="h2" className="text-foreground">
              {step.title}
            </SectionTitle>
          ) : step.title ? (
            <Skeleton className="w-fit">
              <SectionTitle as="h2" className="invisible">
                {step.title}
              </SectionTitle>
            </Skeleton>
          ) : (
            <TextPlaceholder width="w-56" />
          )}
          {step.detail &&
            (ready ? (
              <div className="mt-0.5 text-action text-muted-foreground">{step.detail}</div>
            ) : typeof step.detail === 'string' ? (
              <Skeleton className="mt-0.5 w-fit text-action">
                <span className="invisible">{step.detail}</span>
              </Skeleton>
            ) : (
              <div className="mt-0.5 flex h-5 items-center">
                <Skeleton className="h-3 w-full" />
              </div>
            ))}
        </div>
        {step.docked ? <div className="max-md:hidden md:contents">{action}</div> : action}
      </div>
      {step.content && <div className="space-y-6">{step.content}</div>}
      {!!step.secondary?.length && (
        <div className="flex flex-wrap gap-2">
          {ready
            ? step.secondary.map((item) => <RecordButton key={item.id} place="secondary" item={item} />)
            : step.secondary.map((item, index) => (
                <ActionPlaceholder key={index} place="secondary" item={item} />
              ))}
        </div>
      )}
      {ready &&
        step.feedback &&
        (step.docked ? <div className="max-md:hidden">{step.feedback}</div> : step.feedback)}
    </div>
  );
}

/** A docked step's action on a phone. The panel shows the same one from the tablet on. */
export function RecordDock({ step }: { step: RecordStep }) {
  if (!step.action) return null;
  return (
    <div className="shrink-0 space-y-2 border-t px-4 py-2.5 pb-3 md:hidden">
      {step.kind === 'loading' ? (
        <ActionPlaceholder place="dock" item={step.action} />
      ) : (
        <>
          {step.feedback}
          <RecordButton place="dock" item={step.action} />
        </>
      )}
    </div>
  );
}

/** The address is signed for one reader and expires, so no optimizer and no shared cache may keep the image. */
function PrivateImage({ src, alt }: { src: string; alt: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- short-lived signed private URL; next/image optimization cannot cache it
    <img src={src} alt={alt} className="h-auto max-h-[70dvh] w-full rounded-lg border object-contain" />
  );
}

function groupState(state: RegionState, stacked?: true): RegionState {
  const shown =
    state.kind === 'loading'
      ? ({ kind: 'ready', content: state.skeleton ?? <TextPlaceholder width="w-3/4" /> } as const)
      : state;
  return stacked && shown.kind === 'ready'
    ? { kind: 'ready', content: <div className="space-y-4">{shown.content}</div> }
    : shown;
}

function sections(group?: Group, density?: 'fact' | 'form') {
  return group?.map(({ id, ...item }) => {
    if (item.region) return <Fragment key={id}>{item.region}</Fragment>;
    if (item.image)
      return (
        <div key={id} id={id} tabIndex={-1} className="min-w-0">
          <PrivateImage {...item.image} />
        </div>
      );
    const { stacked, ...section } = item;
    return (
      <div key={id} id={id} tabIndex={-1} className="min-w-0">
        <Section {...(density && { density })} {...section} state={groupState(section.state, stacked)} />
      </div>
    );
  });
}

type StackProps = {
  request?: true;
  main: ReactNode;
  facts?: ReactNode;
  afterMain?: ReactNode;
  afterFacts?: ReactNode;
  tail?: ReactNode;
  groupHistory?: boolean | undefined;
};

/** Leave work, documents and history in source order. The facts track folds
 * under documents on a phone. Its secondary group shares the right column
 * with documents only when there is room for three columns. */
export function RecordStacks({
  request,
  main,
  facts,
  afterMain,
  afterFacts,
  tail,
  groupHistory,
}: StackProps) {
  const documents = afterMain && (
    <aside
      data-pattern-region="side"
      className={cn('record-fold record-stack contents', !afterFacts && 'record-only')}
    >
      <div className="record-stack">{afterMain}</div>
    </aside>
  );
  const details = facts && (
    <div data-pattern-region="facts" className="record-facts record-stack self-start">
      {facts}
    </div>
  );
  const files = afterFacts && (
    <aside
      // Two side regions on one page need a name to tell them apart.
      aria-label={afterMain ? 'Weitere Angaben' : undefined}
      data-pattern-region={afterMain ? undefined : 'side'}
      className={cn('record-fold record-stack contents', afterMain ? 'record-extra' : 'record-only')}
    >
      <div className="record-stack">{afterFacts}</div>
    </aside>
  );
  const track = facts ? (
    <div className="record-track record-stack contents">
      {files}
      {details}
    </div>
  ) : (
    files
  );
  const rest = (
    <>
      {afterFacts ? (
        <div className="record-sides record-stack contents self-stretch">
          {documents}
          {track}
        </div>
      ) : (
        documents
      )}
      {!request && !afterFacts && track}
      {tail && <div className="record-stack relative order-last">{tail}</div>}
    </>
  );
  return (
    <>
      <div data-pattern-region="main" className={cn('record-stack relative', afterFacts && 'record-split')}>
        {main}
      </div>
      {groupHistory && afterFacts ? (
        // On wide records the two side columns have independent rows. The history shares the
        // main column's second row, so a tall side column cannot push it down.
        <div
          className="record-sides record-stack contents self-stretch"
          style={{ gridTemplateRows: 'subgrid', rowGap: 'inherit' }}
        >
          {rest}
        </div>
      ) : (
        rest
      )}
      {/* Keep the request’s existing source order. Its read-only history precedes the customer. */}
      {request && !afterFacts && track}
    </>
  );
}

function Comparison({
  groups,
  work,
}: {
  groups: Extract<RecordGroups, { compareFacts: object }>;
  work: ReactNode;
}) {
  const { compareFacts, facts, side, continuation, history } = groups;
  const values = (
    <compareFacts.pane>{sections(facts, compareFacts.mode === 'form' ? 'form' : 'fact')}</compareFacts.pane>
  );
  return (
    <>
      {work && (
        <div data-pattern-region="main" className="record-stack">
          {work}
        </div>
      )}
      {compareFacts.mode === 'read' && values}
      <div data-pattern-region="original" className="record-stack">
        {sections(compareFacts.original)}
      </div>
      {compareFacts.mode === 'form' && values}
      {side?.afterMain?.length || side?.afterFacts?.length ? (
        <aside data-pattern-region="side" className="record-fold record-only record-stack">
          {sections(side.afterMain)}
          {sections(side.afterFacts)}
        </aside>
      ) : null}
      {continuation?.length || history?.length ? (
        <div data-pattern-region="history" className="record-stack">
          {sections(continuation)}
          {sections(history)}
        </div>
      ) : null}
    </>
  );
}

/** The next step with its loading state, or the region that brings its own. */
export function recordStep(groups: RecordGroups): RecordStep | Region | undefined {
  return groups.kind === 'ready' ? groups.next : groups.next && { ...groups.next, kind: 'loading' };
}

export function RecordContent({ groups }: { groups: RecordGroups }) {
  const next = recordStep(groups);
  const { facts, main, side, continuation, history } = groups;
  const work = (
    <>
      {next && ('region' in next ? next.region : <RecordNextStep step={next} />)}
      {sections(main)}
    </>
  );
  if (groups.compareFacts) return <Comparison groups={groups} work={next || main?.length ? work : null} />;
  return (
    <RecordStacks
      main={work}
      groupHistory={groups.groupHistory}
      facts={facts?.length ? sections(facts, 'fact') : null}
      afterMain={side?.afterMain?.length ? sections(side.afterMain) : null}
      afterFacts={side?.afterFacts?.length ? sections(side.afterFacts) : null}
      tail={
        continuation?.length || history?.length ? (
          <>
            {sections(continuation)}
            {sections(history)}
          </>
        ) : null
      }
    />
  );
}
