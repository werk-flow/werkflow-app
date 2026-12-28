import { FormSteps } from '@/components/shared/form-steps';

import { type PasswordChangeStep } from '@/components/settings/use-password-change-flow';

export function PasswordStepIndicator({ currentStep }: { currentStep: PasswordChangeStep }) {
  const steps = [
    {
      key: 'verify_current',
      label: 'Aktuelles Passwort',
      description: 'Zur Bestätigung deines Kontos',
    },
    {
      key: 'set_new',
      label: 'Neues Passwort',
      description: 'Sicheres Passwort festlegen',
    },
  ] as const;

  return <FormSteps steps={steps} current={currentStep} />;
}
