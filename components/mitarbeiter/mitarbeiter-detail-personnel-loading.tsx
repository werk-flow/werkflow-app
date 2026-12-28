import { FileDown, Plus } from 'lucide-react';

import { SectionTitle } from '@/components/shared/section-title';
import { EMPLOYEE_QUALIFICATIONS, EMPLOYEE_RESPONSIBILITIES } from './mitarbeiter-detail-labels';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';

function versionPlaceholder() {
  return (
    <ListRow variant="record" skeleton className="flex items-start gap-2.5 py-3 sm:gap-4">
      <Skeleton className="h-9 w-24 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-1 md:flex-row">
        <Skeleton className="min-h-10 flex-1" />
        <div className="flex">
          <IconButtonSkeleton />
          <IconButtonSkeleton />
        </div>
      </div>
    </ListRow>
  );
}

function transitionPlaceholder(label: string) {
  return (
    <ListRow variant="record" skeleton className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <Skeleton className="h-10 flex-1 basis-48" />
      <ButtonSkeleton size="sm" variant="outline">
        {label}
      </ButtonSkeleton>
    </ListRow>
  );
}

function personnelLoadingGroup(
  id: string,
  title: string,
  label: string,
  skeleton: React.ReactElement,
  actionIcon = Plus,
) {
  return {
    id,
    title,
    action: { label, icon: actionIcon, loading: true },
    state: { kind: 'loading', skeleton },
  } as const;
}

export const PERSONNEL_LOADING = [
  personnelLoadingGroup('conditions', 'Beschäftigung', 'Hinzufügen', versionPlaceholder()),
  personnelLoadingGroup('schedule', 'Arbeitszeitmodell', 'Hinzufügen', versionPlaceholder()),
  personnelLoadingGroup('sickness', 'Krankmeldungen', 'Erfassen', <Skeleton className="h-16 w-full" />),
  personnelLoadingGroup(
    'lifecycle',
    'Personalprozess',
    'Exportieren',
    <>
      {transitionPlaceholder('Zugang steuern')}
      {transitionPlaceholder('Übergang erfassen')}
    </>,
    FileDown,
  ),
  personnelLoadingGroup('onboarding', 'Onboarding', 'Plan anlegen', <Skeleton className="h-10 w-full" />),
  personnelLoadingGroup(
    'private-files',
    'Geschützte Personalunterlagen',
    'Datei',
    <Skeleton className="h-16 w-full" />,
  ),
];

export function EmployeeQualificationsLoading() {
  return (
    <section className="min-w-0 space-y-4 wrap-anywhere">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle as="h2" className="text-foreground">
          {EMPLOYEE_QUALIFICATIONS}
        </SectionTitle>
        <ButtonSkeleton variant="outline" size="sm">
          Verwalten
        </ButtonSkeleton>
      </div>
      <div className="space-y-2">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-5.5 w-24" />
      </div>
      <div className="space-y-2">
        <Skeleton className="h-4 w-20" />
        <ListRow variant="record" skeleton>
          <Skeleton className="h-9 w-full" />
        </ListRow>
      </div>
    </section>
  );
}

export function ResponsibilitiesLoading() {
  return (
    <div className="space-y-3">
      <SectionTitle as="h2" className="text-foreground">
        {EMPLOYEE_RESPONSIBILITIES}
      </SectionTitle>
      <Skeleton className="h-10 w-40" />
      <Skeleton className="h-5 w-full" />
    </div>
  );
}
