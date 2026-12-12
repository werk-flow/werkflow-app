/** CSS pixel boxes, independent of text, color and skeleton pulse animations. */
type FrameBox = { x: number; y: number; width: number; height: number };
export type LoadingFrame = {
  headerRetained: boolean;
  parts: Record<string, FrameBox>;
  skeletons: Record<string, FrameBox[]>;
  rowCountDependentParts?: string[];
  skeletonNodes?: Record<string, number[]>;
  serverFallbackParts?: string[];
  uncertainServerParts?: string[];
  serverFallbackNodes?: number[];
  incompleteFallback?: boolean;
};

const EDGES = ['x', 'y', 'width', 'height'] as const;

function differs(left: FrameBox, right: FrameBox, rowCountDependent = false): boolean {
  return EDGES.some(
    (edge) => !(rowCountDependent && edge === 'height') && Math.abs(left[edge] - right[edge]) > 8,
  );
}

/** Missing frame parts fail too. Only content height may depend on the number of loaded rows. */
export function frameBreaches(loading: LoadingFrame, ready: LoadingFrame): string[] {
  return [...new Set([...Object.keys(loading.parts), ...Object.keys(ready.parts)])].filter((part) => {
    const before = loading.parts[part];
    const after = ready.parts[part];
    const rowCountDependent =
      loading.rowCountDependentParts?.includes(part) || ready.rowCountDependentParts?.includes(part);
    return !before || !after || differs(before, after, rowCountDependent);
  });
}

/** A late fallback must match its settled region too, even when it is the journey's only skeleton. */
export function skeletonFrameBreaches(frames: readonly LoadingFrame[], ready: LoadingFrame): string[] {
  const changed = new Set<string>();
  for (const frame of frames) {
    const regions = Object.keys(frame.skeletons);
    if (!regions.length) continue;
    const unknownRegion = regions.some((region) => region !== 'header' && !frame.parts[region]);
    for (const part of frameBreaches(frame, ready)) {
      if (
        unknownRegion ||
        regions.includes(part) ||
        part.startsWith('[data-page-') ||
        part.startsWith('[data-scroll-region=')
      )
        changed.add(part);
    }
  }
  return [...changed];
}

type SkeletonLayout = { boxes: FrameBox[]; nodes: number[] | undefined };

function layoutChanged(before: SkeletonLayout, after: SkeletonLayout): boolean {
  const nodes = after.nodes;
  const original = before.nodes;
  // Surviving DOM nodes may finish independently and move with content above them.
  // A new node still compares the complete layout, so a replacement cannot hide as a subset.
  const indexes = nodes?.map((node) => original?.indexOf(node) ?? -1);
  if (indexes?.length && indexes.length < before.boxes.length && indexes.every((index) => index >= 0)) {
    const anchorBefore = before.boxes[indexes[0] ?? -1];
    const anchorAfter = after.boxes[0];
    if (!anchorBefore || !anchorAfter) return true;
    return after.boxes.some((box, at) => {
      const previous = before.boxes[indexes[at] ?? -1];
      return (
        !previous ||
        differs(
          { ...previous, x: previous.x - anchorBefore.x, y: previous.y - anchorBefore.y },
          { ...box, x: box.x - anchorAfter.x, y: box.y - anchorAfter.y },
        )
      );
    });
  }
  return (
    before.boxes.length !== after.boxes.length ||
    after.boxes.some((box, index) => {
      const initial = before.boxes[index];
      return !initial || differs(initial, box);
    })
  );
}

/** A disappearing region is allowed; its replacement skeleton must retain the first layout. */
export function changingSkeletons(frames: readonly LoadingFrame[]): string[] {
  const first = new Map<string, SkeletonLayout>();
  const changed = new Set<string>();
  for (const frame of frames) {
    for (const [region, boxes] of Object.entries(frame.skeletons)) {
      const previous = first.get(region);
      const layout = { boxes, nodes: frame.skeletonNodes?.[region] };
      if (!previous) first.set(region, layout);
      else if (layoutChanged(previous, layout)) changed.add(region);
    }
  }
  return [...changed];
}

/** Surviving nodes can finish independently, but their first painted positions stay within 8 px. */
export function movedSkeletons(frames: readonly LoadingFrame[]): string[] {
  const first = new Map<string, Map<number, FrameBox>>();
  const moved = new Set<string>();
  for (const frame of frames) {
    for (const [region, boxes] of Object.entries(frame.skeletons)) {
      let positions = first.get(region);
      if (!positions) first.set(region, (positions = new Map()));
      for (const [index, box] of boxes.entries()) {
        const node = frame.skeletonNodes?.[region]?.[index];
        if (node === undefined) continue;
        const before = positions.get(node);
        if (!before) positions.set(node, box);
        else if (Math.abs(box.x - before.x) > 8 || Math.abs(box.y - before.y) > 8) moved.add(region);
      }
    }
  }
  return [...moved];
}
