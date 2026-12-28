import { Briefcase, Clock, Mail } from 'lucide-react';
import type { ComponentProps } from 'react';
import { ListContentFrame } from '@/components/shared/list-page-frame';
import { ListFigures } from '@/components/shared/list-figures';

export type DirectoryTab = 'members' | 'invitations' | 'teams' | 'qualifications';
export const DIRECTORY_FILTERS = {
  members: { label: 'Status', icon: Clock },
  invitations: { label: 'Status', icon: Mail },
  qualifications: { label: 'Art', icon: Briefcase },
};
const TABS: { value: DirectoryTab; label: string; placeholder: string }[] = [
  { value: 'members', label: 'Mitglieder', placeholder: 'Name oder E-Mail' },
  { value: 'invitations', label: 'Einladungen', placeholder: 'E-Mail' },
  { value: 'teams', label: 'Teams', placeholder: 'Teamname' },
  { value: 'qualifications', label: 'Qualifikationen', placeholder: 'Qualifikation oder Mitarbeiter' },
];
export function directoryTab(values: string[]): DirectoryTab {
  return values.length === 1 ? (TABS.find((t) => t.value === values[0])?.value ?? 'members') : 'members';
}
export const INVITATION = { label: 'Mitarbeiter einladen', docked: true };
export const REFRESH = 'Tabellen aktualisieren';
export function hasInvitation(tab: DirectoryTab) {
  return tab === 'members' || tab === 'invitations';
}

type Frame = ComponentProps<typeof ListContentFrame<DirectoryTab>>;
export function DirectoryContent({
  tab,
  counts = {},
  onChange,
  search,
  ...frame
}: Pick<Frame, 'phoneFilter' | 'filters' | 'chips' | 'notice' | 'results'> & {
  figures: React.ReactElement;
  detail?: React.ReactElement | undefined;
  tab: DirectoryTab;
  counts?: Partial<Record<DirectoryTab, number>>;
  onChange?: (tab: DirectoryTab) => void;
  search?: { value: string; onChange: (value: string) => void; onRefresh: () => Promise<void> };
}) {
  const active = TABS.find((item) => item.value === tab);
  const counted = (item: (typeof TABS)[number]) => ({
    ...item,
    ...(counts[item.value] !== undefined && { count: counts[item.value] }),
  });
  const control = onChange ? { value: tab, onChange } : { loading: true as const };
  const tools: Frame['search'] = {
    label: `${active?.label} suchen`,
    placeholder: active?.placeholder ?? '',
    refresh: REFRESH,
    ...(search ?? { loading: true }),
  };
  return frame.detail ? (
    <ListContentFrame<DirectoryTab>
      figures={frame.figures}
      phoneFilter={frame.phoneFilter}
      filters={frame.filters}
      chips={frame.chips}
      notice={frame.notice}
      results={frame.results}
      tabs={{ label: 'Mitarbeiter', items: TABS.map(counted), ...control }}
      search={tools}
      detail={frame.detail}
    />
  ) : (
    <ListContentFrame<DirectoryTab>
      figures={frame.figures}
      phoneFilter={frame.phoneFilter}
      filters={frame.filters}
      chips={frame.chips}
      notice={frame.notice}
      results={frame.results}
      tabs={{ label: 'Mitarbeiter', items: TABS.map(counted), ...control }}
      search={tools}
    />
  );
}
type Totals = { members?: number; working?: number; pending?: number; approvals?: number };
export function DirectoryFigures({
  totals,
  open,
}: {
  totals: Totals;
  open?: (tab: DirectoryTab, value?: string) => void;
}) {
  const items: ComponentProps<typeof ListFigures>['items'][number][] = [];
  const { members, working, pending, approvals } = totals;
  if (members !== undefined)
    items.push({
      value: members,
      label: members === 1 ? 'Mitglied' : 'Mitglieder',
      action: { label: 'Alle anzeigen', onClick: () => open?.('members') },
    });
  if (working !== undefined)
    items.push({
      value: working,
      label: working === 1 ? 'arbeitet gerade' : 'arbeiten gerade',
      action: { label: 'Anzeigen', onClick: () => open?.('members', 'working') },
    });
  if (pending)
    items.push({
      value: pending,
      label: pending === 1 ? 'offene Einladung' : 'offene Einladungen',
      action: { label: 'Ansehen', onClick: () => open?.('invitations', 'pending') },
    });
  if (approvals)
    items.push({
      value: approvals,
      label: approvals === 1 ? 'ausstehender Antrag' : 'ausstehende Anträge',
      action: { label: 'Prüfen', href: '/zeiterfassung?tab=approvals' },
    });
  return <ListFigures items={items} loading={!open} />;
}
