import { PageHeader } from '@/components/shared/page-header';
import { PageBody } from '@/components/shared/page-shell';
import { MarkerBlock } from '../foundation-markers';
import { StatusBlock } from '../foundation-status';
import { mountFixture } from '../mount-fixture';

// The two blocks of the Grundlagen page that markers.spec.ts reads. The page draws 14 more, and under load
// WebKit took most of the 15 s a hook has to load and draw them all.
mountFixture(
  <main>
    <PageHeader title="Grundlagen" subtitle="Ändert sich ein Baustein" />
    <PageBody maxWidth="wide">
      <StatusBlock />
      <MarkerBlock />
    </PageBody>
  </main>,
);
