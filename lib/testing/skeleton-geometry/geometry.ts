/** CSS pixel boxes, independent of text, color and skeleton pulse animations. */
type FrameBox = { x: number; y: number; width: number; height: number };
export type LoadingFrame = {
  headerRetained: boolean;
  parts: Record<string, FrameBox>;
  skeletons: Record<string, FrameBox[]>;
  rowCountDependentParts?: string[];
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

/** A disappearing region is allowed; its replacement skeleton must retain the first layout. */
export function changingSkeletons(frames: readonly LoadingFrame[]): string[] {
  const first = new Map<string, FrameBox[]>();
  const changed = new Set<string>();
  for (const frame of frames) {
    for (const [region, boxes] of Object.entries(frame.skeletons)) {
      const previous = first.get(region);
      if (!previous) first.set(region, boxes);
      else if (
        previous.length !== boxes.length ||
        boxes.some((box, index) => {
          const initial = previous[index];
          return !initial || differs(initial, box);
        })
      )
        changed.add(region);
    }
  }
  return [...changed];
}
