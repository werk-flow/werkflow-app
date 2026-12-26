import {
  OwnQualificationRowsSkeleton,
  OwnTeamNamesSkeleton,
} from '@/components/mitarbeiter/own-qualification-rows';
import { OwnQualificationSections } from '@/components/mitarbeiter/own-qualification-sections';
import { ListContentFrame, ListPageSkeleton } from '@/components/shared/list-page-frame';

/** Known before the read: the page and its loading screen show the same header. */
export const QUALIFIKATIONEN_HEADER = {
  title: 'Qualifikationen',
  summary: 'Deine Teams, Fähigkeiten und Zertifizierungen im Überblick.',
};

export function QualifikationenContentSkeleton() {
  return (
    <ListContentFrame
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
    <ListPageSkeleton title={QUALIFIKATIONEN_HEADER.title} summary={QUALIFIKATIONEN_HEADER.summary}>
      <QualifikationenContentSkeleton />
    </ListPageSkeleton>
  );
}
