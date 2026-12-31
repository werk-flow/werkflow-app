import { AreaNav } from '@/components/shared/area-nav';

export const WORK_CREATE_LABEL = 'Erstellen';

const WORK_ROUTES = [
  { href: '/auftraege', label: 'Aufträge', exact: true },
  { href: '/arbeitsvorlagen', label: 'Arbeitsvorlagen', exact: true },
];

export function WorkAreaNav() {
  return <AreaNav ariaLabel="Aufträge und Arbeitsvorlagen" items={WORK_ROUTES} />;
}
