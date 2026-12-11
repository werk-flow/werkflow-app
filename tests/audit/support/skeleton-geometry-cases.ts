import { surfaceTargets, type SurfaceGroup } from '../../../lib/testing/selection/surface-groups';
import type { CaptureSpec } from './acceptance-rounds';

/** Each allowed role gets its own capture. Admin-only destinations retain their server guard. */
export function skeletonGeometryCases(group: SurfaceGroup): CaptureSpec[] {
  return surfaceTargets(group).flatMap((target) => {
    const roles: CaptureSpec['role'][] =
      target.role === 'admin' && !['/kennzahlen', '/einstellungen/grosshaendler'].includes(target.route)
        ? ['admin', 'buero']
        : [target.role];
    return roles.flatMap((role) => {
      const id = `${role}-${target.route.replaceAll('/', '-').replaceAll('[', '').replaceAll(']', '')}`;
      const base = { role, route: target.route, widths: [1280, 375], schemes: ['light', 'dark'] } as const;
      return [
        { ...base, id, view: { kind: 'page' } },
        ...target.tabs.map(
          (value): CaptureSpec => ({ ...base, id: `${id}-${value}`, view: { kind: 'tab', value } }),
        ),
      ] satisfies CaptureSpec[];
    });
  });
}

/** Keep the larger areas within the same runtime target as the layout sweeps. */
export const SKELETON_ROUND_PARTS: Readonly<Partial<Record<SurfaceGroup, number>>> = {
  settings: 3,
  service: 2,
};

export function skeletonGeometryRoundCases(group: SurfaceGroup, part = 0): CaptureSpec[] {
  return skeletonGeometryCases(group).slice(part * 16, (part + 1) * 16);
}
