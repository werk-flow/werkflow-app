import { Check, FileUp } from 'lucide-react';

import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';

export const OWN_PERSONNEL_ACTIONS_TITLE = 'Meine Personalaufgaben';

/** The row of one own requirement or document. */
export const OWN_PERSONNEL_ROW_CLASS = 'p-3.5 px-0 md:py-3';
/** What stands in that row: its text, and the controls below it on phones. */
export const OWN_PERSONNEL_ROW_LINE_CLASS =
  'flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3';

/** The note and the upload above the rows. Without `onUpload` both are placeholders of the same size. */
export function OwnPersonnelActionsIntro({
  prestart,
  onUpload,
}: {
  prestart: boolean;
  onUpload?: () => void;
}) {
  const note = prestart
    ? 'Bis zum Zugangsstart siehst du nur freigegebene Unterlagen und deine Onboardingaufgaben.'
    : 'Freigegebene Personalunterlagen und Aufgaben, die dich selbst betreffen.';
  const upload = (
    <>
      <FileUp aria-hidden="true" className="size-4" /> Nachweis hochladen
    </>
  );
  return (
    <div className="flex flex-col items-start gap-3 sm:flex-row sm:justify-between">
      {onUpload ? (
        <>
          <p className="min-w-0 text-xs text-muted-foreground">{note}</p>
          <Button size="sm" variant="outline" className="shrink-0" onClick={onUpload}>
            {upload}
          </Button>
        </>
      ) : (
        <>
          <Skeleton className="min-w-0 text-xs">
            <span className="invisible">{note}</span>
          </Skeleton>
          <ButtonSkeleton size="sm" variant="outline">
            {upload}
          </ButtonSkeleton>
        </>
      )}
    </div>
  );
}

const SKELETON_ROW_KEYS = [0, 1, 2] as const;

/** The page before the first working day while its route or its read loads. */
export function PersonnelOwnActionsSkeleton() {
  return (
    <Section
      title={OWN_PERSONNEL_ACTIONS_TITLE}
      state={{
        kind: 'loading',
        skeleton: (
          <div className="space-y-2" aria-hidden="true">
            <OwnPersonnelActionsIntro prestart />
            <div className="divide-y">
              {SKELETON_ROW_KEYS.map((key) => (
                <ListRow key={key} variant="plain" skeleton className={OWN_PERSONNEL_ROW_CLASS}>
                  <div className={OWN_PERSONNEL_ROW_LINE_CLASS}>
                    <div className="space-y-1.5">
                      <Skeleton className="h-4 w-40" />
                      <Skeleton className="h-3 w-56 max-w-full" />
                    </div>
                    <div className="flex justify-end">
                      <ButtonSkeleton size="sm" variant="outline">
                        <Check className="size-4" /> Bestätigen
                      </ButtonSkeleton>
                    </div>
                  </div>
                </ListRow>
              ))}
            </div>
          </div>
        ),
      }}
    />
  );
}
