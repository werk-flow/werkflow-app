import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';
import { PageTabs } from '@/components/ui/page-tabs';

const TABS = [
  { value: 'tasks', label: 'Zu erledigen' },
  { value: 'notes', label: 'Benachrichtigungen', short: 'Mitteilungen' },
  { value: 'own', label: 'Meine Anträge' },
];
const AREAS = [
  { value: 'Alle', label: 'Alle' },
  { value: 'Team', label: 'Team' },
  { value: 'Ausführung', label: 'Ausführung' },
  { value: 'Verkauf', label: 'Verkauf' },
  { value: 'Betrieb', label: 'Betrieb' },
];

type Switch = { loading: true } | { loading?: false; value: string; onChange: (value: string) => void };
export function TaskTabs({ desktop, counts, ...props }: Switch & { desktop: boolean; counts?: number[] }) {
  if (props.loading)
    return (
      <TabStripSkeleton
        items={TABS.filter((item) => desktop || item.value !== 'own').map((item) => ({ ...item, count: 0 }))}
      />
    );
  return (
    <PageTabs
      label="Aufgaben"
      items={TABS.map((item, index) => ({ ...item, count: counts?.[index] ?? 0 }))}
      omit={desktop ? '' : 'own'}
      value={props.value}
      onChange={props.onChange}
    />
  );
}
export function AreaTabs(props: Switch & { areas?: ReadonlySet<string> | null }) {
  if (props.loading) return <TabStripSkeleton viewSwitch items={AREAS} />;
  const { areas } = props;
  return (
    <PageTabs
      label="Bereich"
      viewSwitch
      items={AREAS.filter(({ value }) => !areas || value === 'Alle' || areas.has(value))}
      value={props.value}
      onChange={props.onChange}
    />
  );
}
