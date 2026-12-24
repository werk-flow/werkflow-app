import type { ReactNode } from 'react';
import {
  OwnQualificationRowsSkeleton,
  OwnTeamNamesSkeleton,
} from '@/components/mitarbeiter/own-qualification-rows';
import { OwnQualificationSections } from '@/components/mitarbeiter/own-qualification-sections';
import { ListPage, ListPageContent } from '@/components/shared/list-page';

export function QualifikationenFrame({ children }: { children: ReactNode }) {
  return (
    <ListPage title="Qualifikationen" summary="Deine Teams, Fähigkeiten und Zertifizierungen im Überblick.">
      {children}
    </ListPage>
  );
}

export function QualifikationenContentSkeleton() {
  return (
    <ListPageContent
      results={{
        kind: 'loading',
        skeleton: (
          <OwnQualificationSections
            teams={<OwnTeamNamesSkeleton />}
            qualifications={<OwnQualificationRowsSkeleton />}
          />
        ),
      }}
    />
  );
}

export function QualifikationenPageSkeleton() {
  return (
    <QualifikationenFrame>
      <QualifikationenContentSkeleton />
    </QualifikationenFrame>
  );
}
