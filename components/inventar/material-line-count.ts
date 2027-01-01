import type { ProjectMaterialSummary } from '@/lib/inventory/types';

/** A project's own lines and those of its jobs. In a file of its own, because a field worker's project page reaches it. */
export function materialLineCount(direct: number, groups: ProjectMaterialSummary['jobGroups']) {
  return groups.reduce((count, group) => count + group.lines.length, direct);
}
