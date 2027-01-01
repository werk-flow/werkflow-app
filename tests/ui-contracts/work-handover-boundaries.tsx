import { useEffect, useState } from 'react';

import type { WorkHandoverGates } from '@/components/auftraege/handover/work-handover-gates';
import { WorkHandoverNextStep } from '@/components/auftraege/handover/work-handover-next-step';
import {
  WorkHandoverArea,
  workHandoverFacts,
  WorkHandoverWorkLink,
} from '@/components/auftraege/handover/work-handover-record';
import { WorkHandoverSection } from '@/components/auftraege/handover/work-handover-review';
import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';
import { firstOpenWorkspace } from './example-handover';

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

const JOB_HREF = '/auftraege/AUF-2026-163';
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
      <WorkHandoverArea>
        <WorkHandoverSection
          initialWorkspace={workspace}
          gates={gates}
          callHref={null}
          facts={workHandoverFacts(workspace, null)}
          workLink={<WorkHandoverWorkLink targetType={workspace.targetType} href={JOB_HREF} />}
          nextStep={<WorkHandoverNextStep targetType={workspace.targetType} href={JOB_HREF} />}
        />
      </WorkHandoverArea>
    </main>
  );
}
