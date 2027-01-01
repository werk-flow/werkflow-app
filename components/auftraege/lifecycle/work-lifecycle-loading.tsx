import { Play } from 'lucide-react';
import { RecordNextStep } from '@/components/shared/record-groups';
import { ReadinessStrip } from '@/components/shared/record-rows';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Card } from '@/components/ui/card';
import { FormDisclosureSkeleton } from '@/components/ui/form-disclosure';
import { SectionTitle } from '@/components/shared/section-title';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { NO_BLOCKERS, NO_DEPENDENCIES, pointHeader, SCHEDULE_PLACEHOLDER } from './work-lifecycle-empty';

export function workPlaceholder(words: string, className = 'text-action') {
  return (
    <Skeleton className={className}>
      <span className="invisible">{words}</span>
    </Skeleton>
  );
}

function openPoint(title: string, hint: string) {
  return (
    <div>
      <div className={pointHeader(true)}>
        <Skeleton>
          <SectionTitle className="invisible">{title}</SectionTitle>
        </Skeleton>
        <ButtonSkeleton variant="ghost" size="sm" className="-ml-3" buttonClassName="px-3">
          <span className="size-4" />
          Hinzufügen
        </ButtonSkeleton>
      </div>
      {workPlaceholder(hint)}
    </div>
  );
}

const checks: [string, string][] = [
  ['Kapazität & Verfügbarkeit', 'Konflikte am geplanten Termin'],
  ['Qualifikationen', 'Konflikte am geplanten Termin'],
  ['Einsatzort', 'Hauptgebäude'],
  ['Fahrzeit', 'Nicht bewertet'],
  ['Material', 'Kein Materialbedarf geplant.'],
  ['Werkzeuge', 'Nicht bewertet'],
];

export const officeWorkLoading = (
  <div className="flex flex-col gap-4">
    <div className="space-y-3">
      <RecordNextStep
        step={{
          kind: 'loading',
          title: 'Nächster Schritt: Arbeit starten',
          detail: SCHEDULE_PLACEHOLDER,
          action: { label: 'Ausführung starten', icon: Play },
        }}
      />
      <div className="space-y-2 pt-3.5 @4xl/detail:pt-4.5">
        {workPlaceholder('Einsatzbereitschaft', 'w-fit text-base leading-5 font-semibold')}
        <div>
          <ReadinessStrip loading families={checks.map(() => 'open')}>
            {null}
          </ReadinessStrip>
          <div className="grid gap-2.5 gap-x-5 lg:grid-cols-3">
            {checks.map(([name, value]) => (
              <div key={name} className="flex min-w-0 items-start gap-1.5 text-action wrap-anywhere">
                <Skeleton className="-my-px size-5.5 shrink-0 rounded-full" />
                <div className="flex flex-1 justify-between lg:block">
                  <span {...skeletonProps('font-medium wrap-normal')}>
                    <span className="invisible">{name}</span>
                  </span>
                  <span {...skeletonProps('ml-1.75 text-right')}>
                    <span className="invisible">{value}</span>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
    <div className="flex gap-2">
      <ButtonSkeleton variant="outline" size="sm">
        Stornieren
      </ButtonSkeleton>
      <ButtonSkeleton variant="outline" size="sm">
        <span className="size-4" />
        Parken
      </ButtonSkeleton>
    </div>
    <div className="grid gap-6 lg:grid-cols-2">
      {openPoint('Blocker & Parkplatz', [NO_BLOCKERS.title, NO_BLOCKERS.reason].join(' '))}
      {openPoint(
        'Voraussetzungen',
        [NO_DEPENDENCIES.title, NO_DEPENDENCIES.reason, NO_DEPENDENCIES.nextStep('Hinzufügen')].join(' '),
      )}
    </div>
    <FormDisclosureSkeleton className="w-40" />
    {/* The office reviews the handover of every job, so its card always ends the work (`WorkHandoverSummary`). */}
    <Card className="gap-0 border py-0">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div>
          {workPlaceholder('Übergabe an das Büro', 'w-fit font-semibold')}
          {workPlaceholder('Noch kein Übergabepaket', 'mt-1 w-fit text-sm')}
        </div>
        <ButtonSkeleton variant="outline">Übergabestand ansehen</ButtonSkeleton>
      </div>
    </Card>
  </div>
);
