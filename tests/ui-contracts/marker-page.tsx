import { createRoot } from 'react-dom/client';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody } from '@/components/shared/page-shell';
import { MarkerBlock } from './foundation-markers';
import { StatusBlock } from './foundation-status';
import { OwnProblemReportsContractFixture } from './problem-report-boundaries';

/**
 * What markers.spec.ts opens, in a bundle of its own. The bundle of every fixture is six times as large, and
 * the Grundlagen page draws 14 more blocks. WebKit reads both through a connection to its container, and
 * under load that alone took the 15 s a hook has.
 */
const container = document.getElementById('root');
if (!container) throw new Error('No root.');
createRoot(container).render(
  window.uiContractFixture === 'own-problem-reports' ? (
    <OwnProblemReportsContractFixture />
  ) : (
    <main>
      <PageHeader title="Grundlagen" subtitle="Ändert sich ein Baustein" />
      <PageBody maxWidth="wide">
        <StatusBlock />
        <MarkerBlock />
      </PageBody>
    </main>
  ),
);
