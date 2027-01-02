import { QUALIFIKATIONEN_HEADER } from '@/components/loading-states/qualifikationen-page-skeleton';
import { OwnQualifications } from '@/components/mitarbeiter/own-qualifications';
import { ListPage } from '@/components/shared/list-page';
import { ListContentFrame } from '@/components/shared/list-page-frame';

export default function QualificationsPage() {
  return (
    <ListPage
      title={QUALIFIKATIONEN_HEADER.title}
      summary={QUALIFIKATIONEN_HEADER.summary}
      back={QUALIFIKATIONEN_HEADER.back}
    >
      <ListContentFrame results={{ kind: 'ready', content: <OwnQualifications /> }} />
    </ListPage>
  );
}
