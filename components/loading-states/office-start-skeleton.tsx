import { SideGroups, SideGroupSkeleton } from '@/components/shared/list-panes';

const GROUP_KEYS = [0, 1] as const;
const ROW_KEYS = [0, 1, 2] as const;

/** Mirrors the start page's groups: a heading with the way into Aufgaben over plain task rows. */
export function OfficeStartSkeleton() {
  return (
    <SideGroups>
      {GROUP_KEYS.map((group) => (
        <SideGroupSkeleton key={group} rows={ROW_KEYS} />
      ))}
    </SideGroups>
  );
}
