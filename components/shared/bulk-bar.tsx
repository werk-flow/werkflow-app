'use client';

import { Ellipsis, RefreshCw, X, type LucideIcon } from 'lucide-react';
import { useContext, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { SelectionBarRef } from '@/components/shared/list-selection';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ErrorText } from '@/components/ui/error-text';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

type Action = {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  variant?: 'destructive';
};

type State =
  | { kind: 'ready' | 'loading'; count: number; actions: readonly Action[] }
  | { kind: 'empty' }
  | { kind: 'failed'; count: number; retry: () => void };

/** Measure the actual buttons, including their labels. The overflow trigger
 * takes the same space as clear. Hidden choices stay measurable when the page gets wider. */
function useVisibleActions() {
  const frame = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(Infinity);
  const [stacked, setStacked] = useState(false);
  useLayoutEffect(() => {
    const host = frame.current;
    const bar = host?.querySelector<HTMLElement>('[role="toolbar"]');
    const row = bar?.querySelector<HTMLElement>('[data-pattern-region="actions"]');
    const clear = bar?.querySelector<HTMLElement>('[data-pattern-region="clear"]');
    if (!host || !bar || !row || !clear) return;
    const buttons = Array.from(row.querySelectorAll<HTMLElement>('[data-choice]'));
    const fit = () => {
      const available = host.clientWidth - (bar.offsetWidth - row.offsetWidth);
      const gap = parseFloat(getComputedStyle(row).columnGap);
      // Measure the label itself, so changing layout cannot change the decision.
      const first = buttons[0];
      const label = first?.querySelector('span');
      const icon = first?.querySelector('svg');
      const room = available - (buttons.length > 1 ? gap + clear.offsetWidth : 0);
      const stack = Boolean(
        first &&
          label &&
          icon &&
          label.offsetWidth +
            icon.clientWidth +
            parseFloat(getComputedStyle(first).columnGap) +
            2 * parseFloat(getComputedStyle(first).paddingLeft) >
            room,
      );
      setStacked(stack);
      let used = 0;
      const firstHidden = buttons.findIndex((button, index) => {
        if (stack && index > 0) return true;
        used += button.offsetWidth + (index ? gap : 0);
        const more = index < buttons.length - 1 ? gap + clear.offsetWidth : 0;
        return used + more > available;
      });
      setLimit(firstHidden < 0 ? buttons.length : firstHidden);
    };
    fit();
    const observer = new ResizeObserver(fit);
    for (const element of [host, clear, ...buttons]) observer.observe(element);
    return () => observer.disconnect();
  });
  return { frame, limit, stacked };
}

function Choice({
  action,
  loading,
  hidden,
  stacked,
}: {
  action: Action;
  loading: boolean;
  hidden: boolean;
  stacked: boolean;
}) {
  const { label, icon: Icon, onClick, disabled, variant } = action;
  const tone = variant === 'destructive' ? 'text-sidebar-destructive' : 'text-accent-foreground';
  return (
    <Button
      data-choice=""
      type="button"
      variant="ghost"
      size="icon"
      label={label}
      onClick={onClick}
      disabled={loading || disabled}
      inert={hidden}
      className={cn('w-auto md:w-auto px-1 md:px-3', stacked && 'flex-col', hidden && 'invisible absolute')}
    >
      <Icon className={tone} />
      <span className={cn(tone, 'text-xs md:text-action')}>{label}</span>
    </Button>
  );
}

function MoreActions({ actions, loading }: { actions: readonly Action[]; loading: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" label="Weitere Aktionen" disabled={loading}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end">
        {actions.map(({ label, icon: Icon, onClick, disabled, variant }) => (
          <DropdownMenuItem
            key={label}
            onSelect={onClick}
            disabled={disabled ?? false}
            variant={variant ?? 'default'}
          >
            <Icon />
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
  if (!keys.includes(event.key)) return;
  const buttons = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'),
  ).filter((button) => !button.inert);
  const current = buttons.findIndex((button) => button === event.target);
  if (current < 0) return;
  event.preventDefault();
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? buttons.length - 1
        : current + (event.key === 'ArrowLeft' ? -1 : 1);
  buttons[(next + buttons.length) % buttons.length]?.focus();
}

/** The page column anchors the floating bar. The spacer lets the last row scroll clear of it. */
export function BulkBar({ label, state, onClear }: { label: string; state: State; onClear: () => void }) {
  const { frame, limit, stacked } = useVisibleActions();
  const register = useContext(SelectionBarRef);
  if (state.kind === 'empty' || state.count < 1) return null;
  const loading = state.kind === 'loading';
  const actions: readonly Action[] =
    state.kind === 'failed'
      ? [{ label: 'Erneut versuchen', icon: RefreshCw, onClick: state.retry }]
      : state.actions;

  return (
    <div className="h-20 shrink-0">
      <div
        ref={frame}
        className={cn(
          'bulk-frame @container pointer-events-none absolute inset-x-0 bottom-0 mx-4 z-20 flex justify-center md:mb-6',
          register ? 'mb-3' : 'mb-4',
        )}
      >
        <div
          ref={register}
          // Take the outer hairline from the page. Only the inner dividers use the rail's border.
          data-pattern="bulk-bar"
          role="toolbar"
          aria-label={label}
          aria-busy={loading || undefined}
          onKeyDown={moveFocus}
          className="rail pointer-events-auto flex max-w-full items-center gap-0.5 rounded-lg bar-frame shadow-float text-action leading-normal animate-bulk-bar max-md:w-full"
        >
          <div
            data-pattern-region="count"
            aria-live="polite"
            className="shrink-0 font-semibold whitespace-nowrap text-accent-foreground"
          >
            {loading ? (
              <Skeleton>
                <span className="invisible">{state.count} ausgewählt</span>
              </Skeleton>
            ) : (
              <>{state.count} ausgewählt</>
            )}
            {state.kind === 'failed' && (
              <ErrorText className="sr-only">Auswahl konnte nicht geladen werden.</ErrorText>
            )}
          </div>
          <div className="ml-2 h-4.5 w-px shrink-0 bg-border sm:mx-2" />
          <div
            data-pattern-region="actions"
            className={cn(
              'flex min-w-0 grow items-center gap-0 sm:gap-1',
              actions.length === 1 ? 'justify-center' : 'justify-end',
            )}
          >
            {actions.map((action, index) => (
              <Choice
                key={action.label}
                action={action}
                loading={loading}
                hidden={index >= limit}
                stacked={stacked && !index}
              />
            ))}
            {limit < actions.length && <MoreActions actions={actions.slice(limit)} loading={loading} />}
          </div>
          <div className="h-4.5 w-px shrink-0 bg-border sm:mx-2" />
          <Button
            data-pattern-region="clear"
            type="button"
            variant="ghost"
            size="icon"
            label="Auswahl aufheben"
            onClick={onClear}
          >
            <X />
          </Button>
        </div>
      </div>
    </div>
  );
}
