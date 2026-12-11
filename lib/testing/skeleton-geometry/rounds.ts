import type { SurfaceGroup } from '../selection/surface-groups';

/** Split independent theme journeys without increasing a round's runtime budget. */
export const SKELETON_ROUND_PARTS: Readonly<Partial<Record<SurfaceGroup, number>>> = {
  work: 2,
  requests: 2,
  time: 4,
  people: 2,
  settings: 6,
  inventory: 2,
  commercial: 2,
  service: 3,
  field: 2,
};
