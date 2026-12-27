'use client';

import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DOUBLE_TAP_MS } from '@/lib/ui/double-tap';
import { cn } from '@/lib/utils';

/**
 * The one way a photo or an image document opens (werk-flow/werkflow-planning#923, N16):
 * full screen, pinch or double tap to zoom, drag to look around while zoomed,
 * swipe down to close. Double click zooms with a mouse.
 */

type View = { scale: number; x: number; y: number };
type Point = { x: number; y: number };
type Gesture =
  | { kind: 'pinch'; startDistance: number; startMidpoint: Point; startView: View }
  | { kind: 'pan'; start: Point; startView: View }
  | { kind: 'swipe'; start: Point }
  | null;

const REST: View = { scale: 1, x: 0, y: 0 };
const MAX_SCALE = 4;
const TAP_SCALE = 2.5;
/** A finger that moves less than this taps. */
const TAP_SLOP_PX = 10;
/** A swipe down past this closes the viewer. */
const SWIPE_CLOSE_PX = 120;

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** The frame on screen and the size the picture is drawn at inside it, before any zoom. */
type Bounds = { frame: DOMRect; image: { width: number; height: number } };

/**
 * Keeps the zoomed image in its frame: along an axis where it overhangs, it
 * slides no further than its overhang; where it fits, it stays centered.
 */
function clampView(view: View, bounds: Bounds | undefined): View {
  if (view.scale <= 1 || !bounds) return REST;
  const { frame, image } = bounds;
  const limitX = Math.max(0, (image.width * view.scale - frame.width) / 2);
  const limitY = Math.max(0, (image.height * view.scale - frame.height) / 2);
  return {
    scale: view.scale,
    x: Math.max(-limitX, Math.min(limitX, view.x)),
    y: Math.max(-limitY, Math.min(limitY, view.y)),
  };
}

/** A screen point relative to the frame's center, where the unzoomed image's center sits. */
function fromCenter(at: Point, frame: DOMRect): Point {
  return { x: at.x - frame.left - frame.width / 2, y: at.y - frame.top - frame.height / 2 };
}

/**
 * The view at `scale` that puts the image point found under `from` in
 * `view` under `to`: the point a gesture holds stays under the fingers.
 */
function zoomedAround(view: View, scale: number, from: Point, to: Point): View {
  const ratio = scale / view.scale;
  return { scale, x: to.x - (from.x - view.x) * ratio, y: to.y - (from.y - view.y) * ratio };
}

/** Zooms to `TAP_SCALE` with the tapped point held in place, or back to the whole image. */
function toggledView(view: View, at: Point, bounds: Bounds | undefined): View {
  if (view.scale > 1 || !bounds) return REST;
  const tapped = fromCenter(at, bounds.frame);
  return clampView(zoomedAround(REST, TAP_SCALE, tapped, tapped), bounds);
}

/** The gesture the fingers now on the image begin: two pinch; one pans a zoomed image, or swipes. */
function gestureOf(fingers: readonly Point[], startView: View): Gesture {
  const [first, second] = fingers;
  if (first && second)
    return {
      kind: 'pinch',
      startDistance: distance(first, second),
      startMidpoint: midpoint(first, second),
      startView,
    };
  if (!first) return null;
  return startView.scale > 1 ? { kind: 'pan', start: first, startView } : { kind: 'swipe', start: first };
}

/** Where a move takes the image: a new view, or how far a swipe has pulled it down. */
function stepOf(
  gesture: Exclude<Gesture, null>,
  fingers: readonly Point[],
  at: Point,
  bounds: Bounds | undefined,
): { view: View } | { swipeY: number } | null {
  if (gesture.kind === 'pinch') {
    const [first, second] = fingers;
    if (!first || !second || !bounds) return null;
    const { startView } = gesture;
    const scale = Math.min(MAX_SCALE, (startView.scale * distance(first, second)) / gesture.startDistance);
    // The detail between the fingers stays between them, wherever they move.
    const from = fromCenter(gesture.startMidpoint, bounds.frame);
    const to = fromCenter(midpoint(first, second), bounds.frame);
    return { view: zoomedAround(startView, scale, from, to) };
  }
  if (gesture.kind === 'swipe') return { swipeY: Math.max(0, at.y - gesture.start.y) };
  const { startView, start } = gesture;
  return {
    view: clampView(
      { scale: startView.scale, x: startView.x + at.x - start.x, y: startView.y + at.y - start.y },
      bounds,
    ),
  };
}

type Tap = { time: number; at: Point };

function isSecondTap(previous: Tap | null, tap: Tap): boolean {
  return (
    previous !== null &&
    tap.time - previous.time < DOUBLE_TAP_MS &&
    distance(previous.at, tap.at) < TAP_SLOP_PX * 3
  );
}

function useZoomGestures(onSwipeDown: () => void) {
  const frameRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture>(null);
  const moved = useRef(false);
  const lastTap = useRef<Tap | null>(null);
  const lastPointerType = useRef('mouse');
  const [view, setView] = useState<View>(REST);
  const [swipeY, setSwipeY] = useState(0);
  const [moving, setMoving] = useState(false);
  const frame = (): Bounds | undefined => {
    const element = frameRef.current;
    const image = element?.querySelector('img');
    if (!element || !image) return undefined;
    const rect = element.getBoundingClientRect();
    // The img fills the frame and object-contain fits the picture inside it, so the
    // picture's size follows from its proportions; before it loads, the frame stands in.
    const fit = Math.min(rect.width / image.naturalWidth, rect.height / image.naturalHeight);
    const drawn = Number.isFinite(fit)
      ? { width: image.naturalWidth * fit, height: image.naturalHeight * fit }
      : { width: rect.width, height: rect.height };
    return { frame: rect, image: drawn };
  };

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    lastPointerType.current = event.pointerType;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 1) moved.current = false;
    // A second finger turns a swipe into a pinch: the pulled-down distance goes back.
    else setSwipeY(0);
    setMoving(true);
    gesture.current = gestureOf([...pointers.current.values()], view);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId) || !gesture.current) return;
    const at = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, at);
    const current = gesture.current;
    if (current.kind === 'pinch' || distance(at, current.start) > TAP_SLOP_PX) moved.current = true;
    const step = stepOf(current, [...pointers.current.values()], at, frame());
    if (step && 'view' in step) setView(step.view);
    else if (step) setSwipeY(step.swipeY);
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;
    const ended = gesture.current;
    const settled = clampView(view, frame());
    setView(settled);
    // One finger of a pinch lifts: the other pans on from here.
    gesture.current = gestureOf([...pointers.current.values()], settled);
    setSwipeY(0);
    if (pointers.current.size > 0) return;
    setMoving(false);
    if (event.type === 'pointercancel') return;
    if (ended?.kind === 'swipe' && swipeY > SWIPE_CLOSE_PX) return onSwipeDown();
    if (moved.current || event.pointerType === 'mouse') return;
    const tap = { time: event.timeStamp, at: { x: event.clientX, y: event.clientY } };
    if (isSecondTap(lastTap.current, tap)) setView(toggledView(settled, tap.at, frame()));
    lastTap.current = isSecondTap(lastTap.current, tap) ? null : tap;
  }

  return {
    frameRef,
    view,
    swipeY,
    moving,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: onPointerUp,
      // Chromium follows a double tap with a dblclick; the taps already toggled.
      onDoubleClick: (event: React.MouseEvent<HTMLDivElement>) => {
        if (lastPointerType.current === 'mouse')
          setView(toggledView(view, { x: event.clientX, y: event.clientY }, frame()));
      },
    },
  };
}

/** An image that zooms and pans in place; a swipe down at full size calls `onSwipeDown`. */
export function ZoomableImage({
  src,
  alt,
  onSwipeDown,
  onError,
}: {
  src: string;
  alt: string;
  onSwipeDown: () => void;
  onError?: (() => void) | undefined;
}) {
  const { frameRef, view, swipeY, moving, handlers } = useZoomGestures(onSwipeDown);
  return (
    <div
      ref={frameRef}
      data-slot="zoomable-image"
      data-zoomed={view.scale > 1 ? 'true' : undefined}
      className="flex size-full touch-none items-center justify-center overflow-hidden select-none"
      {...handlers}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- object URLs and short-lived signed URLs; next/image cannot load or cache them */}
      <img
        src={src}
        alt={alt}
        draggable={false}
        onError={onError}
        className={cn('size-full object-contain', !moving && 'transition-transform')}
        style={{
          transform: `translate(${view.x}px, ${view.y + swipeY}px) scale(${view.scale})`,
          opacity: swipeY > 0 ? Math.max(0.4, 1 - swipeY / (SWIPE_CLOSE_PX * 3)) : undefined,
        }}
      />
    </div>
  );
}

type PhotoViewerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  src: string;
  alt: string;
  title: string;
  /** The picture did not load: the opener closes the viewer and offers the next try. */
  onError?: () => void;
};

/**
 * A photo full screen over everything else; Escape, the close button and a swipe down close it.
 * Load it with `lazyDialog` on the opener's intent, so a page that shows photos carries none of it.
 */
export function PhotoViewer({ open, onOpenChange, src, alt, title, onError }: PhotoViewerProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex !h-dvh !max-h-dvh !w-screen flex-col gap-0 overflow-hidden rounded-none border-0 bg-black p-0 text-white sm:!max-w-none sm:rounded-none sm:border-0">
        <DialogHeader className="px-4 py-3">
          <DialogTitle className="truncate text-white">{title}</DialogTitle>
          <DialogDescription className="sr-only">
            Zum Vergrößern zweimal tippen oder mit zwei Fingern ziehen, zum Schließen nach unten wischen.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1">
          <ZoomableImage src={src} alt={alt} onSwipeDown={() => onOpenChange(false)} onError={onError} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
