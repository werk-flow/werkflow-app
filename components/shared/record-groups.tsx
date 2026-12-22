import type { ComponentProps, ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { SectionTitle } from './section-title';
import { Section } from '@/components/shared/section';
import { KindIcon } from '@/components/ui/kind-icon';
import { Skeleton } from '@/components/ui/skeleton';

import {
  ActionPlaceholder,
  RecordButton,
  type RecordAction,
  type RecordLabel,
  type StepAction,
} from './record-actions';

type Group = readonly (ComponentProps<typeof Section> & { id: string })[];
export type RecordGroups = {
  facts?: Group;
  main?: Group;
  side?: { afterMain?: Group; afterFacts?: Group };
  continuation?: Group;
  history?: Group;
} & ({ kind: 'ready'; next?: RecordStep } | { kind: 'loading'; next?: LoadingStep });

type LoadingStep = { action?: RecordLabel; detail?: boolean; secondary?: readonly RecordLabel[] };
/** A title and optional detail without an action form the read-only next notice. */
type RecordStep =
  | (LoadingStep & { kind: 'loading' })
  | {
      kind?: 'ready';
      title: string;
      detail?: ReactNode;
      action?: StepAction;
      secondary?: readonly RecordAction[];
      feedback?: ReactElement;
    };

function TextPlaceholder({ width }: { width: 'w-56' | 'w-3/4' }) {
  return (
    <div className="flex h-5 items-center">
      <Skeleton className={cn('h-3.5 max-w-full', width)} />
    </div>
  );
}

function NextStep({ step }: { step: RecordStep }) {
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
          ) : (
            <TextPlaceholder width="w-56" />
          )}
          {step.detail &&
            (ready ? (
              <div className="mt-0.5 text-action text-muted-foreground">{step.detail}</div>
            ) : (
              <div className="mt-0.5 flex h-5 items-center">
                <Skeleton className="h-3 w-full" />
              </div>
            ))}
        </div>
        {step.action &&
          (ready ? (
            <RecordButton place="next" item={step.action} />
          ) : (
            <ActionPlaceholder place="next" item={step.action} />
          ))}
      </div>
      {!!step.secondary?.length && (
        <div className="flex flex-wrap gap-2">
          {ready
            ? step.secondary.map((item) => <RecordButton key={item.id} place="secondary" item={item} />)
            : step.secondary.map((item, index) => (
                <ActionPlaceholder key={index} place="secondary" item={item} />
              ))}
        </div>
      )}
      {ready && step.feedback}
    </div>
  );
}

function sections(group?: Group, fact = false) {
  return group?.map(({ id, ...section }) => (
    <div key={id} id={id} tabIndex={-1} className="min-w-0">
      <Section
        {...(fact && { density: 'fact' })}
        {...section}
        state={
          section.state.kind === 'loading'
            ? { kind: 'ready', content: section.state.skeleton ?? <TextPlaceholder width="w-3/4" /> }
            : section.state
        }
      />
    </div>
  ));
}

/** The two desktop tracks dissolve into one phone flow or three wide tracks.
 * Work and facts span both side rows. The flexible last row’s extra
 * height never pushes the second side group down. */
export function RecordStacks({
  main,
  facts,
  afterMain,
  afterFacts,
  tail,
}: {
  main: ReactNode;
  facts?: ReactNode;
  afterMain?: ReactNode;
  afterFacts?: ReactNode;
  tail?: ReactNode;
}) {
  const files = afterFacts && (
    <aside data-pattern-region={afterMain ? undefined : 'side'} className="record-fold record-last contents">
      <div className="record-stack">{afterFacts}</div>
    </aside>
  );
  return (
    <>
      <div className="record-track record-stack contents">
        <div className="record-center record-stack contents">
          <div data-pattern-region="main" className="record-stack">
            {main}
          </div>
          {tail && <div className="record-stack order-last">{tail}</div>}
        </div>
        {afterMain && (
          <aside
            data-pattern-region="side"
            className={cn('record-fold contents', !afterFacts && 'record-last')}
          >
            <div className="record-stack">{afterMain}</div>
          </aside>
        )}
        {!facts && files}
      </div>
      {facts && (
        <div className="record-track record-stack contents">
          <div data-pattern-region="facts" className="record-facts record-stack">
            {facts}
          </div>
          {files}
        </div>
      )}
    </>
  );
}

export function RecordContent({ groups }: { groups: RecordGroups }) {
  const next =
    groups.kind === 'ready' ? groups.next : groups.next && { ...groups.next, kind: 'loading' as const };
  const { facts, main, side, continuation, history } = groups;
  return (
    <RecordStacks
      main={
        <>
          {next && <NextStep step={next} />}
          {sections(main)}
        </>
      }
      facts={facts?.length ? sections(facts, true) : null}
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
