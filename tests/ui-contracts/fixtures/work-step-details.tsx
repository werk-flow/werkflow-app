import { useEffect, useState } from 'react';
import { InstructionItemDetailsDialog } from '@/components/auftraege/instructions/job-instruction-item-details-dialog';
import { instructionSteps } from '../instruction-service-boundaries';
import { mountFixture } from '../mount-fixture';

declare global {
  interface Window {
    /** Live data brings a colleague's change of the open step. */
    uiContractRefreshStep: () => void;
  }
}

const [firstStep, secondStep] = instructionSteps;
if (!firstStep || !secondStep) throw new Error('The step details contract needs two steps.');
const openedStep = {
  ...firstStep,
  notes: 'Ventil langsam öffnen',
  evidenceRequirements: [
    {
      id: 'evidence-1',
      description: 'Foto vom Ventil',
      documentCategory: 'photo',
      fulfillment: null,
    },
  ],
  predecessors: [{ id: secondStep.id, content: secondStep.content }],
};

function StepDetails(): React.JSX.Element {
  const [step, setStep] = useState<typeof firstStep>(openedStep);
  useEffect(() => {
    window.uiContractRefreshStep = () =>
      setStep({ ...openedStep, notes: 'Ventil ersetzen', evidenceRequirements: [], predecessors: [] });
  }, []);
  return (
    <InstructionItemDetailsDialog
      open
      onOpenChange={() => undefined}
      item={step}
      allItems={[step, secondStep]}
      onSaved={() => undefined}
    />
  );
}

mountFixture(<StepDetails />);
