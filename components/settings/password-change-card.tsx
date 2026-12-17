'use client';

import { ShieldCheck } from 'lucide-react';

import { NewPasswordFieldsForm } from '@/components/password/new-password-fields-form';
import { AccountSecurityCard, AccountSecurityPanel } from '@/components/settings/account-security-parts';
import { PasswordStepIndicator } from '@/components/settings/password-step-indicator';
import { usePasswordChangeFlow } from '@/components/settings/use-password-change-flow';
import { VerifyCurrentPasswordStep } from '@/components/settings/verify-current-password-step';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { SectionError } from '@/components/ui/section-error';

export function PasswordChangeCard() {
  const {
    step,
    formError,
    emailUnavailable,
    retryEmailRead,
    isCurrentPasswordSubmitting,
    isForgotPasswordRedirecting,
    isPasswordSubmitting,
    currentPasswordForm,
    startFlow,
    resetFlow,
    backToVerificationStep,
    onCurrentPasswordSubmit,
    onPasswordSubmit,
    handleForgotPassword,
  } = usePasswordChangeFlow();

  return (
    <AccountSecurityCard card="password">
      <AccountSecurityPanel
        card="password"
        value="Passwort aktualisieren"
        action={
          step === 'idle' ? (
            <Button type="button" onClick={startFlow}>
              Passwort ändern
            </Button>
          ) : null
        }
      />

      {step !== 'idle' ? (
        <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <PasswordStepIndicator currentStep={step} />

          <div className="space-y-5 rounded-lg border bg-background p-5">
            {emailUnavailable ? (
              <SectionError
                title="Deine E-Mail-Adresse konnte nicht geladen werden"
                onRetry={retryEmailRead}
              />
            ) : null}
            <ErrorText>{formError}</ErrorText>

            {step === 'verify_current' ? (
              <VerifyCurrentPasswordStep
                currentPasswordForm={currentPasswordForm}
                isCurrentPasswordSubmitting={isCurrentPasswordSubmitting}
                isForgotPasswordRedirecting={isForgotPasswordRedirecting}
                onCurrentPasswordSubmit={onCurrentPasswordSubmit}
                handleForgotPassword={handleForgotPassword}
                resetFlow={resetFlow}
              />
            ) : null}

            {step === 'set_new' ? (
              <SetNewPasswordStep
                formError={formError}
                isPasswordSubmitting={isPasswordSubmitting}
                onPasswordSubmit={onPasswordSubmit}
                backToVerificationStep={backToVerificationStep}
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </AccountSecurityCard>
  );
}

type PasswordFlowState = ReturnType<typeof usePasswordChangeFlow>;

function SetNewPasswordStep({
  formError,
  isPasswordSubmitting,
  onPasswordSubmit,
  backToVerificationStep,
}: Pick<
  PasswordFlowState,
  'formError' | 'isPasswordSubmitting' | 'onPasswordSubmit' | 'backToVerificationStep'
>) {
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <div className="flex items-center gap-2 text-foreground">
          <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
          <p className="text-base font-semibold">Schritt 2: Neues Passwort festlegen</p>
        </div>
        <p className="text-sm text-muted-foreground">
          Hinterlege jetzt dein neues Passwort und bestätige es zur Sicherheit ein zweites Mal.
        </p>
      </div>

      <NewPasswordFieldsForm
        formError={formError}
        isSubmitting={isPasswordSubmitting}
        submitLabel="Passwort aktualisieren"
        submittingLabel="Passwort wird aktualisiert…"
        onSubmit={onPasswordSubmit}
        onBack={backToVerificationStep}
      />
    </div>
  );
}
