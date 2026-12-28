import { Play } from 'lucide-react';
import { RecordNextStep } from '@/components/shared/record-groups';
import { ReadinessStrip } from '@/components/shared/record-rows';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { FormDisclosureSkeleton } from '@/components/ui/form-disclosure';
import { SectionTitle } from '@/components/shared/section-title';
import { Skeleton } from '@/components/ui/skeleton';
import { NO_BLOCKERS, NO_DEPENDENCIES } from './work-lifecycle-empty';

export function workPlaceholder(words: string, className = 'text-action') {
  return (
    <Skeleton className={className}>
      <span className="invisible">{words}</span>
    </Skeleton>
  );
}

function openPoint(title: string, action: string, hint: string) {
  return (
    <div>
      <div className="mb-1 flex min-h-9 flex-wrap items-center justify-between gap-x-2">
        <Skeleton>
          <SectionTitle className="invisible">{title}</SectionTitle>
        </Skeleton>
        <ButtonSkeleton variant="ghost" size="sm" className="-ml-2.5" buttonClassName="px-2.5">
          <span className="size-4" />
          {action}
        </ButtonSkeleton>
      </div>
      {workPlaceholder(hint)}
    </div>
  );
}

const checks: [string, string][] = [
  ['Kapazität & Verfügbarkeit', 'Keine Konflikte am 01.01.2026.'],
  ['Qualifikationen', 'Keine Konflikte am 01.01.2026.'],
  ['Einsatzort', 'Hauptgebäude'],
  ['Fahrzeit', 'Nicht bewertet'],
  ['Material', 'Eine Position ist nicht reserviert.'],
  ['Werkzeuge', 'Nicht bewertet'],
];

export const officeWorkLoading = (
  <div className="flex flex-col gap-4">
    <div className="space-y-3">
      <RecordNextStep
        step={{
          kind: 'loading',
          title: 'Nächster Schritt: Arbeit starten',
          detail: true,
          action: { label: 'Ausführung starten', icon: Play },
        }}
      />
      <div className="space-y-2 pt-4">
        {workPlaceholder('Einsatzbereitschaft', 'w-fit text-base leading-5 font-semibold')}
        <div>
          <ReadinessStrip loading families={['open', 'open', 'open', 'open', 'open', 'open']}>
            {null}
          </ReadinessStrip>
          <div className="grid gap-2.5 gap-x-5 lg:grid-cols-3">
            {checks.map(([name, value]) => (
              <div
                key={name}
                className="flex min-w-0 flex-wrap items-start gap-x-2 text-action wrap-anywhere"
              >
                <div className="inline-flex items-start gap-1.5 font-medium">
                  <Skeleton className="-my-px size-5.5 shrink-0 rounded-full" />
                  {workPlaceholder(name, 'font-medium')}
                </div>
                {workPlaceholder(value, 'w-fit')}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="flex gap-2">
        <Skeleton className="h-5.5 w-20 rounded-sm" />
        <Skeleton className="h-5.5 w-24 rounded-sm" />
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
      {openPoint(
        'Blocker & Parkplatz',
        'Blocker hinzufügen',
        [NO_BLOCKERS.title, NO_BLOCKERS.reason].join(' '),
      )}
      {openPoint(
        'Voraussetzungen',
        'Voraussetzung hinzufügen',
        [NO_DEPENDENCIES.title, NO_DEPENDENCIES.reason, NO_DEPENDENCIES.nextStep].join(' '),
      )}
    </div>
    <FormDisclosureSkeleton className="w-40" />
  </div>
);
