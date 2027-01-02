import type { ReactNode } from 'react';
import {
  OwnQualificationNote,
  OwnQualificationRowsSkeleton,
  OwnTeamNamesSkeleton,
} from '@/components/mitarbeiter/own-qualification-frame';
import { Section } from '@/components/shared/section';

/** The two sections and the note below them. The skeleton shows them too: both titles are known while loading. */
export function OwnQualificationSections({
  teams,
  qualifications,
}: Record<'teams' | 'qualifications', ReactNode>) {
  return (
    <div>
      <Section title="Meine Teams" density="form" state={{ kind: 'ready', content: teams }} />
      <Section
        title="Meine Qualifikationen"
        density="form"
        state={{
          kind: 'ready',
          content: (
            <>
              {qualifications}
              <OwnQualificationNote />
            </>
          ),
        }}
      />
    </div>
  );
}

export function OwnQualificationSectionsSkeleton() {
  return (
    <OwnQualificationSections
      teams={<OwnTeamNamesSkeleton />}
      qualifications={<OwnQualificationRowsSkeleton />}
    />
  );
}
