'use client';

import { FormStepActions } from '@/components/shared/form-steps';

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
        <div className="grid grid-cols-1 gap-4">
          <PasswordStepIndicator currentStep={step} />

          <div className="grid grid-cols-1 gap-4">
            {emailUnavailable ? (
              <SectionError
                title="Deine E-Mail-Adresse konnte nicht geladen werden"
                onRetry={retryEmailRead}
              />
            ) : null}
            <ErrorText>{formError}</ErrorText>

            {step === 'verify_current' ? (
              <VerifyCurrentPasswordStep
                primary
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
                primary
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
  primary,
  formError,
  isPasswordSubmitting,
  onPasswordSubmit,
  backToVerificationStep,
}: { primary: boolean } & Pick<
  PasswordFlowState,
  'formError' | 'isPasswordSubmitting' | 'onPasswordSubmit' | 'backToVerificationStep'
>) {
  return (
    <>
      <div>
        <p className="text-action font-semibold">Schritt 2: Neues Passwort festlegen</p>
        <p className="text-sm text-muted-foreground">
          Hinterlege jetzt dein neues Passwort und bestätige es zur Sicherheit ein zweites Mal.
        </p>
      </div>
      <NewPasswordFieldsForm
        formError={formError}
        onSubmit={onPasswordSubmit}
        footer={
          <FormStepActions>
            <Button
              type="button"
              variant="outline"
              onClick={backToVerificationStep}
              disabled={isPasswordSubmitting}
            >
              Zurück
            </Button>
            <Button
              type="submit"
              variant={primary ? 'default' : 'outline'}
              size={primary ? 'form-submit' : 'default'}
              pending={isPasswordSubmitting}
            >
              {isPasswordSubmitting ? 'Passwort wird aktualisiert…' : 'Passwort aktualisieren'}
            </Button>
          </FormStepActions>
        }
      />
    </>
  );
}
