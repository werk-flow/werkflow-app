import { useEffect, useState } from 'react';

import { workHandoverFacts } from '@/components/auftraege/handover/work-handover-facts';
import type { WorkHandoverGates } from '@/components/auftraege/handover/work-handover-gates';
import { WorkHandoverNextStep } from '@/components/auftraege/handover/work-handover-next-step';
import { WorkHandoverReviewContent } from '@/components/auftraege/handover/work-handover-review';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';

declare global {
  interface Window {
    /** Set by a spec's init script: the job has no content to hand over yet. */
    uiContractHandoverWithoutSources?: boolean;
    /** Renders the review with the props a revalidating action's answer carries. */
    uiContractHandoverServerRender?: (
      patch: Partial<WorkHandoverWorkspace>,
      gates?: Partial<WorkHandoverGates>,
    ) => void;
  }
}

const JOB_ID = '9a000000-0000-4000-8000-000000000163';

/** An execution-complete job whose handover was never opened: no package, no draft. */
function firstOpenWorkspace(withSources: boolean): WorkHandoverWorkspace {
  return {
    targetType: 'job',
    targetId: JOB_ID,
    targetSnapshot: {
      targetType: 'job',
      targetId: JOB_ID,
      number: 'AUF-2026-163',
      title: 'Thermostat tauschen',
      customerName: 'Familie Muster',
      contactName: 'Erika Muster',
      contactRole: 'Hausverwaltung',
      contactEmail: null,
      contactPhone: '+49 561 5550142',
      siteName: 'Wohnhaus',
      siteAddress: 'Musterweg 1, 34117 Kassel',
    },
    executionState: 'execution_complete',
    executionVersion: 3,
    packageId: '9a000000-0000-4000-8000-000000000164',
    packageVersion: 0,
    packageState: 'missing',
    currentReleaseId: null,
    currentReleaseNumber: null,
    currentReleaseDocumentId: null,
    commercialReadiness: null,
    selectedSourceKeys: [],
    staleSourceCount: 0,
    availableSources: withSources
      ? [
          {
            key: 'artifact:9a000000-0000-4000-8000-000000000165',
            kind: 'work_artifact_revision',
            label: 'Arbeitsbericht Thermostat',
            description: 'Freigegebener Arbeitsnachweis · Version 1',
            workArtifactRevisionId: '9a000000-0000-4000-8000-000000000165',
            documentId: null,
            documentVersionNumber: null,
            documentStoragePath: null,
            childHandoverReleaseId: null,
          },
        ]
      : [],
    gateSnapshot: {},
    gateFingerprint: 'contract-gates',
    releases: [],
    events: [],
  };
}

const NO_OPEN_CHECKS: WorkHandoverGates = { activeClocks: 0, overrideable: [], warnings: [], unassessed: [] };

/** The handover review of a job opened for the first time. */
export function WorkHandoverContractFixture(): React.JSX.Element {
  const [workspace, setWorkspace] = useState(() =>
    firstOpenWorkspace(!window.uiContractHandoverWithoutSources),
  );
  const [gates, setGates] = useState(NO_OPEN_CHECKS);
  useEffect(() => {
    window.uiContractHandoverServerRender = (patch, nextGates) => {
      setWorkspace((current) => ({ ...current, ...patch }));
      if (nextGates) setGates({ ...NO_OPEN_CHECKS, ...nextGates });
    };
  }, []);
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <WorkHandoverReviewContent
        initialWorkspace={workspace}
        gates={gates}
        facts={workHandoverFacts(workspace)}
        nextStep={<WorkHandoverNextStep targetType={workspace.targetType} href="/auftraege/AUF-2026-163" />}
        links={{ work: '/auftraege/AUF-2026-163', call: 'tel:+495615550142', route: 'geo:0,0?q=Musterweg' }}
      />
    </main>
  );
}
