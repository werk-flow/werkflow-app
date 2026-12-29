import type { SurfaceGroup } from '../selection/surface-groups';

/**
 * Split independent theme journeys without increasing a round's runtime budget. An area whose
 * every case is excluded (excluded-routes.json) runs no round: 0 parts and no registered group.
 * When the exclusion shrinks, lib/testing/spec-support/skeleton-geometry-cases.test.ts fails until
 * its rounds return here, in lib/testing/selection/skeleton-groups.ts and as spec files
 * (time: 4 parts of 4 cases, field-time: 1).
 */
export const SKELETON_ROUND_PARTS: Readonly<Partial<Record<SurfaceGroup, number>>> = {
  work: 3,
  requests: 2,
  templates: 2,
  customers: 2,
  time: 0,
  people: 2,
  personnel: 2,
  settings: 8,
  inventory: 3,
  commercial: 3,
  service: 3,
  field: 2,
  'field-time': 0,
};
