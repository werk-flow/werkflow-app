import { useEffect, useState } from 'react';
import { InstructionItemDetailsDialog } from '@/components/auftraege/instructions/job-instruction-item-details-dialog';
import type { JobInstructionItemWithDetails } from '@/lib/jobs/types';
import { instructionSteps } from '../instruction-service-boundaries';
import { mountFixture } from '../mount-fixture';

declare global {
  interface Window {
    /** Live data brings a colleague's change of the open step. */
    uiContractRefreshStep: (changes?: Partial<JobInstructionItemWithDetails>) => void;
  }
}

const [firstStep, secondStep] = instructionSteps;
if (!firstStep || !secondStep) throw new Error('The step details contract needs two steps.');
const openedStep: JobInstructionItemWithDetails = {
  ...firstStep,
  notes: 'Ventil langsam öffnen',
  evidenceRequirements: [
    {
      id: 'evidence-1',
      description: 'Foto vom Ventil',
      documentCategory: 'photo',
      fulfillment: null,
    },
    {
      id: 'evidence-2',
      description: 'Druckprotokoll',
      documentCategory: 'report',
      fulfillment: null,
    },
  ],
  predecessors: [{ id: secondStep.id, content: secondStep.content }],
};
const otherSteps = [secondStep];

function StepDetails(): React.JSX.Element {
  const [step, setStep] = useState(openedStep);
  useEffect(() => {
    window.uiContractRefreshStep = (changes) =>
      setStep({
        ...openedStep,
        notes: 'Ventil ersetzen',
        evidenceRequirements: [],
        predecessors: [],
        ...changes,
      });
  }, []);
  return (
    <InstructionItemDetailsDialog
      open
      onOpenChange={() => undefined}
      item={step}
      allItems={[step, ...otherSteps]}
      onSaved={() => undefined}
    />
  );
}

mountFixture(<StepDetails />);
