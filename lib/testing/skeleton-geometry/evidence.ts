import {
  changingSkeletons,
  frameBreaches,
  movedSkeletons,
  skeletonFrameBreaches,
  type LoadingFrame,
} from './geometry';

/** Remove only nodes whose complete element lies inside a recorded server fallback boundary. */
function clientSkeletons(frame: LoadingFrame): LoadingFrame {
  const skeletons: LoadingFrame['skeletons'] = {};
  const skeletonNodes: NonNullable<LoadingFrame['skeletonNodes']> = {};
  for (const [region, boxes] of Object.entries(frame.skeletons)) {
    for (const [index, box] of boxes.entries()) {
      const node = frame.skeletonNodes?.[region]?.[index];
      if (node !== undefined && frame.serverFallbackNodes?.includes(node)) continue;
      (skeletons[region] ??= []).push(box);
      if (node !== undefined) (skeletonNodes[region] ??= []).push(node);
    }
  }
  return { ...frame, skeletons, skeletonNodes };
}

/** A key is optional only when every witness comes from an explicitly delimited server fallback. */
export function skeletonEvidence({
  loading,
  ready,
  frames,
  missingFrame,
  tab,
}: {
  loading: LoadingFrame;
  ready: LoadingFrame;
  frames: readonly LoadingFrame[];
  missingFrame: boolean;
  tab: boolean;
}): { breaches: string[]; mayAppear: string[] } {
  if (frames.some((frame) => frame.incompleteFallback))
    throw new Error('A fallback boundary is incomplete; geometry provenance cannot be attributed.');
  type Witness = 'exact' | 'optional' | 'uncertain';
  const witnesses = new Map<string, Set<Witness>>();
  const add = (key: string, witness: Witness = 'exact'): void => {
    let sources = witnesses.get(key);
    if (!sources) witnesses.set(key, (sources = new Set()));
    sources.add(witness);
  };
  if (missingFrame) add('loading:missing-page-skeleton');
  else for (const part of frameBreaches(loading, ready)) add(`geometry:${part}`);
  for (const frame of frames)
    for (const part of skeletonFrameBreaches([frame], ready))
      add(
        `geometry:${part}`,
        !missingFrame
          ? 'exact'
          : frame.serverFallbackParts?.includes(part)
            ? 'optional'
            : frame.uncertainServerParts?.includes(part)
              ? 'uncertain'
              : 'exact',
      );
  const mandatoryFrames = missingFrame ? frames.map(clientSkeletons) : frames;
  for (const [kind, compare] of [
    ['replacement', changingSkeletons],
    ['move', movedSkeletons],
  ] as const) {
    const mandatory = new Set(compare(mandatoryFrames));
    for (const region of compare(frames))
      add(`${kind}:${region}`, mandatory.has(region) ? 'exact' : 'optional');
  }
  if (tab && frames.some((frame) => frame.skeletons.header || !frame.headerRetained))
    add('tab:page-header-skeleton');
  const uncertain = [...witnesses].filter(([, sources]) => sources.has('uncertain') && !sources.has('exact'));
  if (uncertain.length)
    throw new Error(
      `Cannot attribute optional server geometry without its owning element: ${uncertain.map(([key]) => key).join(', ')}`,
    );
  return {
    breaches: [...witnesses.keys()].sort(),
    mayAppear: [...witnesses]
      .flatMap(([key, sources]) => (sources.size === 1 && sources.has('optional') ? [key] : []))
      .sort(),
  };
}
