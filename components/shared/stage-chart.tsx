'use client';

import type { LucideIcon } from 'lucide-react';
import {
  Fragment,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';

import { Button } from '@/components/ui/button';
import { figureClass } from '@/components/ui/figure';
import { PlainButton } from '@/components/ui/plain-button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

type Step<Id extends string> = {
  id: Id;
  name: string;
  icon: LucideIcon;
  /** Null while loading. */
  count: number | null;
};
type StageChoice<Id extends string> = {
  steps: readonly Step<Id>[];
  selected: Id;
  onSelect: (stage: Id) => void;
  singular: string;
  plural: string;
};
type Point = { x: number; y: number };

const ORIGIN: Point = { x: 0, y: 0 };
const KEY_STEPS: Readonly<Record<string, Point>> = {
  ArrowLeft: { x: -40, y: 0 },
  ArrowRight: { x: 40, y: 0 },
  ArrowUp: { x: 0, y: -40 },
  ArrowDown: { x: 0, y: 40 },
};
/** A press that moves less than this chooses a stage; one that moves further moves the drawing. */
const DRAG_THRESHOLD = 5;

function StageButton<Id extends string>({
  stage: { id, name, icon: Icon, count },
  singular,
  plural,
  selected,
  onSelect,
  className,
}: StageChoice<Id> & { stage: Step<Id>; className: string }) {
  return (
    <PlainButton
      focusAppearance="surface"
      aria-pressed={id === selected}
      disabled={count === null}
      onClick={() => onSelect(id)}
      className={cn(
        'flex min-w-0 items-center gap-2 rounded-lg border p-3',
        id === selected ? 'bg-accent text-accent-foreground' : 'bg-card hover:bg-hover',
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-5 shrink-0" />
      <span className="min-w-0 flex-1 text-sm font-medium">{name}</span>
      {count === null ? (
        <Skeleton className="h-5 w-8" />
      ) : (
        <span className={figureClass('row')}>
          {count}
          <span className="sr-only">{` ${count === 1 ? singular : plural}`}</span>
        </span>
      )}
    </PlainButton>
  );
}

function Arrow({ down = false }: { down?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width={down ? 12 : 32}
      height={down ? 20 : 12}
      viewBox={down ? '0 0 12 20' : '0 0 32 12'}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 self-center text-muted-foreground"
    >
      <path d={down ? 'M6 1v17M2 14l4 4 4-4' : 'M1 6h29M26 2l4 4-4 4'} />
    </svg>
  );
}

const between = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

/** Moves the drawing with the pointer, and with the arrow keys while a stage has the focus. A part of it always stays in sight. */
function useMovableDrawing() {
  const canvas = useRef<HTMLDivElement>(null);
  const press = useRef<{ pointer: number; from: Point; start: Point; moved: boolean } | null>(null);
  const [offset, setOffset] = useState(ORIGIN);
  const moveTo = (next: Point) => {
    const box = canvas.current?.getBoundingClientRect();
    if (box) setOffset({ x: between(next.x, box.width / 2), y: between(next.y, box.height / 2) });
  };
  return {
    offset,
    recenter: () => setOffset(ORIGIN),
    canvasProps: {
      ref: canvas,
      onPointerDown: (event: PointerEvent) => {
        if (event.button !== 0) return;
        press.current = {
          pointer: event.pointerId,
          from: { x: event.clientX, y: event.clientY },
          start: offset,
          moved: false,
        };
      },
      onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
        const current = press.current;
        if (current?.pointer !== event.pointerId) return;
        // The button was released outside the canvas.
        if (event.buttons === 0) {
          press.current = null;
          return;
        }
        const by = { x: event.clientX - current.from.x, y: event.clientY - current.from.y };
        if (!current.moved) {
          if (Math.hypot(by.x, by.y) < DRAG_THRESHOLD) return;
          current.moved = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        moveTo({ x: current.start.x + by.x, y: current.start.y + by.y });
      },
      onPointerCancel: () => {
        press.current = null;
      },
      onClickCapture: (event: MouseEvent) => {
        // The click that ends a drag chooses no stage. A key's click has no detail and always counts.
        if (press.current?.moved && event.detail > 0) event.stopPropagation();
        press.current = null;
      },
      onKeyDown: (event: KeyboardEvent) => {
        const step = KEY_STEPS[event.key];
        if (!step && event.key !== 'Home') return;
        event.preventDefault();
        moveTo(step ? { x: offset.x + step.x, y: offset.y + step.y } : ORIGIN);
      },
      onFocus: (event: FocusEvent<HTMLDivElement>) => {
        // Tab can reach a stage that was moved out of sight.
        if (!event.target.matches(':focus-visible')) return;
        const box = event.currentTarget.getBoundingClientRect();
        const target = event.target.getBoundingClientRect();
        const outside =
          target.left < box.left ||
          target.right > box.right ||
          target.top < box.top ||
          target.bottom > box.bottom;
        if (outside) setOffset(ORIGIN);
      },
    },
  };
}

function StageCanvas<Id extends string>(props: StageChoice<Id>) {
  const { offset, recenter, canvasProps } = useMovableDrawing();
  const moved = offset.x !== 0 || offset.y !== 0;
  return (
    <div className="relative hidden lg:block">
      <div
        {...canvasProps}
        role="group"
        aria-label="Ablauf, mit den Pfeiltasten verschiebbar"
        className="relative cursor-grab rounded-lg bg-panel py-12 select-none active:cursor-grabbing"
        style={{
          overflow: 'clip',
          touchAction: 'pan-y',
          backgroundImage: 'radial-gradient(circle, var(--border) 0.75px, transparent 1.75px)',
          backgroundSize: '24px 24px',
          backgroundPosition: `${offset.x}px ${offset.y}px`,
        }}
      >
        <div
          className="relative flex justify-center gap-2 px-4"
          style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
        >
          {props.steps.map((stage, index) => (
            <Fragment key={stage.id}>
              {index > 0 && <Arrow />}
              <StageButton {...props} stage={stage} className="w-32 flex-col text-center" />
            </Fragment>
          ))}
        </div>
      </div>
      {moved && (
        <div className="absolute" style={{ right: 12, bottom: 12 }}>
          <Button variant="outline" size="sm" onClick={recenter}>
            Zurück zur Mitte
          </Button>
        </div>
      )}
    </div>
  );
}

/** A movable drawing on wide screens and a vertical list on phones. */
export function StageChart<Id extends string>(props: StageChoice<Id>) {
  return (
    <>
      <StageCanvas {...props} />
      <div className="flex flex-col items-center gap-1 lg:hidden">
        {props.steps.map((stage, index) => (
          <Fragment key={stage.id}>
            {index > 0 && <Arrow down />}
            <StageButton {...props} stage={stage} className="w-full text-left" />
          </Fragment>
        ))}
      </div>
    </>
  );
}
