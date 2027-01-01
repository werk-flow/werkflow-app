import { getSettingsSectionBySlug, isSettingsSectionOpenTo } from '../../../lib/settings/sections';
import { surfaceTargets, type SurfaceGroup } from '../../../lib/testing/selection/surface-groups';
import type { CaptureSpec } from './acceptance-rounds';

function officeCanOpen(route: CaptureSpec['route']): boolean {
  if (['/kennzahlen', '/rechnungen/freigabe', '/einstellungen/grosshaendler'].includes(route)) return false;
  const section = route.startsWith('/einstellungen/')
    ? getSettingsSectionBySlug(route.split('/')[2] ?? '')
    : null;
  return !section || isSettingsSectionOpenTo(section, 'buero');
}

/** Each allowed role gets its own capture. Admin-only destinations retain their server guard. */
export function skeletonGeometryCases(group: SurfaceGroup): CaptureSpec[] {
  return surfaceTargets(group).flatMap((target) => {
    const roles: CaptureSpec['role'][] =
      target.role === 'admin' && officeCanOpen(target.route) ? ['admin', 'buero'] : [target.role];
    return roles.flatMap((role) => {
      const id = `${role}-${target.route.replaceAll('/', '-').replaceAll('[', '').replaceAll(']', '')}`;
      // design-tokens.test.ts and primitive-state-themes.test.ts keep shell geometry identical in dark mode.
      const base = { role, route: target.route, widths: [1280, 375], schemes: ['light'] } as const;
      return [
        { ...base, id, view: { kind: 'page' } },
        ...target.tabs.map(
          (value): CaptureSpec => ({ ...base, id: `${id}-${value}`, view: { kind: 'tab', value } }),
        ),
      ] satisfies CaptureSpec[];
    });
  });
}

export function skeletonGeometryRoundCases(group: SurfaceGroup, part = 0): CaptureSpec[] {
  const size = group === 'time' ? 4 : 8;
  return skeletonGeometryCases(group).slice(part * size, (part + 1) * size);
}
