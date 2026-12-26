/**
 * The dependency advisory check (`static:dependencies`, scripts/check-dependency-security.ts) asks
 * the registry which installed versions have published advisories, so its answer ages without a change
 * here. An automatic change plan that selects it copies a pass only while that pass is under 24 hours
 * old. A registry failure stays a failed, unverified check: it never counts as a pass.
 */
import type { GroupResult } from './group-evidence';

export const ADVISORY_GROUP_ID = 'static:dependencies';
const ADVISORY_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** A completion time in the future is no evidence of age, so it is not fresh either. */
function completedWithinMaxAge(completedAt: string, now: Date): boolean {
  const age = now.getTime() - Date.parse(completedAt);
  return age >= 0 && age <= ADVISORY_MAX_AGE_MS;
}

/** The advisory pass a plan may copy instead of asking the registry again: the group's reusable pass, if it is under 24 hours old. */
export function freshAdvisoryPass(reusable: GroupResult | undefined, now: Date): GroupResult | undefined {
  return reusable?.status === 'passed' && completedWithinMaxAge(reusable.completedAt, now)
    ? reusable
    : undefined;
}
