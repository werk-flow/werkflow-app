import type { ComponentProps, ReactNode } from 'react';

import { ChecklistCheckbox } from '@/components/ui/checkbox';
import { InlinePending } from '@/components/ui/inline-pending';
import { cn } from '@/lib/utils';

type Tick = {
  /** The step's words, which name the box. */
  label: string;
  checked: boolean;
  /** The answer is on its way. The box keeps the keyboard's place; the caller refuses a second press. */
  pending: boolean;
  readOnly: boolean;
  onTick: () => void;
};

type ChecklistRowProps = ComponentProps<'li'> & {
  /** Null while the step has no words yet: its box is drawn, and nobody can tick it. */
  tick: Tick | null;
  /** The label as a field. Only the box ticks then, on a target larger than its mark. */
  editor?: ReactNode;
  /** Quiet lines under the label. */
  children?: ReactNode;
};

const LINE_CLASS = 'flex min-h-13 min-w-0 items-start gap-3.5 py-3.5 sm:min-h-0 sm:py-3';
const LABEL_CLASS = 'block pr-8 text-sm wrap-anywhere whitespace-pre-wrap';
const DETAILS_CLASS = 'mt-1 grid gap-0.5 text-xs wrap-anywhere text-muted-foreground';

/** One step of a list to work through. The whole row ticks it, unless its label is a field. */
export function ChecklistRow({ tick, editor, children, ...props }: ChecklistRowProps) {
  const Line = editor ? 'div' : 'label';
  const Target = editor ? 'label' : 'span';
  return (
    <li {...props} className="relative border-b last:border-b-0">
      <Line className={LINE_CLASS}>
        <Target className="relative shrink-0">
          {editor && <span className="absolute left-1/2 top-1/2 size-11 -translate-x-1/2 -translate-y-1/2" />}
          <ChecklistCheckbox
            checked={tick?.checked ?? false}
            disabled={!tick || tick.readOnly}
            aria-hidden={!tick}
            aria-label={tick?.label}
            aria-disabled={tick?.pending}
            onTick={tick?.onTick}
          />
        </Target>
        <span className="min-w-0 flex-1">
          {/* The free end holds the spinner, so a save moves no word. */}
          <span className={cn(LABEL_CLASS, tick?.checked && !editor && 'text-muted-foreground')}>
            {editor || tick?.label}
          </span>
          {children && <span className={DETAILS_CLASS}>{children}</span>}
        </span>
      </Line>
      {tick?.pending && <InlinePending active className="absolute top-4 right-0 sm:top-3" />}
    </li>
  );
}
