import { FormSteps } from '@/components/shared/form-steps';

import { type EmailChangeWizardState } from '@/lib/settings/email-change.types';

export function EmailChangeStepIndicator({ currentStep }: { currentStep: EmailChangeWizardState['step'] }) {
  const steps = [
    {
      key: 'verify_current',
      label: 'Aktuelle E-Mail bestätigen',
      description: 'Code an die aktuelle Adresse',
    },
    {
      key: 'enter_new',
      label: 'Neue E-Mail eingeben',
      description: 'Neue Adresse für das Konto',
    },
    {
      key: 'verify_new',
      label: 'Neue E-Mail bestätigen',
      description: 'Code aus dem neuen Postfach',
    },
  ] as const;

  return <FormSteps steps={steps} current={currentStep} />;
}
