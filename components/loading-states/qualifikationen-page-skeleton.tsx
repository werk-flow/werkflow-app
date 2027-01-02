import { OwnQualificationSectionsSkeleton } from '@/components/mitarbeiter/own-qualification-sections';
import { ListContentFrame, ListPageSkeleton } from '@/components/shared/list-page-frame';

/** Known before the read: the page and its loading screen show the same header. The profile shows the same content. */
export const QUALIFIKATIONEN_HEADER = {
  title: 'Qualifikationen',
  summary: 'Deine Teams, Fähigkeiten und Zertifizierungen im Überblick.',
  back: { label: 'Profil', href: '/einstellungen/profil' },
};

export function QualifikationenPageSkeleton() {
  return (
    <ListPageSkeleton
      title={QUALIFIKATIONEN_HEADER.title}
      summary={QUALIFIKATIONEN_HEADER.summary}
      back={QUALIFIKATIONEN_HEADER.back}
    >
      <ListContentFrame results={{ kind: 'loading', skeleton: <OwnQualificationSectionsSkeleton /> }} />
    </ListPageSkeleton>
  );
}
