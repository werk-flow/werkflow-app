import { useEffect, useState } from 'react';
import { JobInstructionItemsCard } from '@/components/auftraege/instructions/job-instruction-items-card';
import { HydratedPage, hydratePage } from '../hydration-boundaries';
import { instructionSteps } from '../instruction-service-boundaries';
import { mountHydration } from '../mount-fixture';

function InstructionPage(): React.JSX.Element {
  const { office = false, twoSteps = false } = window.uiContractInstructionPage ?? {};
  const [items, setItems] = useState(() => instructionSteps.slice(0, twoSteps ? 2 : 1));
  useEffect(() => {
    // A route refresh delivers a new server list for the same rows.
    window.hydrationContract = {
      change: () =>
        setItems((current) =>
          current.map((item) => ({ ...item, content: `${item.content} (aktualisiert)` })),
        ),
    };
  }, []);
  return (
    <HydratedPage>
      <JobInstructionItemsCard
        jobId="job-1"
        initialItems={items}
        isAdminOrManager={office}
        currentUserActor={null}
      />
    </HydratedPage>
  );
}

mountHydration((root) => hydratePage(root, <InstructionPage />));
