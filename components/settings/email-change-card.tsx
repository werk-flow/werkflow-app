'use client';

import { useLayoutEffect, useRef } from 'react';

import { EMAIL_START, EmailSummary } from '@/components/settings/account-security-parts';
import { EmailChangeStepIndicator } from '@/components/settings/email-change-step-indicator';
import {
  EmailChangeCompletedNotice,
  EmailChangeCompletionPendingNotice,
} from '@/components/settings/email-change-status-panels';
import { EnterNewEmailStep, VerifyEmailStep } from '@/components/settings/email-change-steps';
import { useEmailChangeWizard } from '@/components/settings/use-email-change-wizard';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { type EmailChangeWizardState } from '@/lib/settings/email-change.types';
import { focusLateArrival } from '@/lib/ui/focus-on-mount';

type EmailChangeCardProps = {
  initialState: EmailChangeWizardState;
  onActiveChange?: (active: boolean) => void;
};

export function EmailChangeCard({ initialState, onActiveChange }: EmailChangeCardProps) {
  const wizard = useEmailChangeWizard(initialState);
  const { wizardState, completionState, formError } = wizard;
  const startButton = useRef<HTMLButtonElement>(null);
  const shownStep = useRef(wizardState.step);

  // Both forms stay open. Only a step with a submit takes priority over the password form.
  const active =
    wizardState.step !== 'idle' &&
    wizardState.step !== 'completion_pending' &&
    !(wizardState.step === 'enter_new' && wizard.timers.currentEmailVerificationWindowExpired);
  useLayoutEffect(() => {
    onActiveChange?.(active);
  }, [active, onActiveChange]);

  // The person's own action ended the steps, and the control that had the focus is gone with them.
  // A page that opens and a refreshed one (`initialState`) keep their focus.
  useLayoutEffect(() => {
    const ended = wizardState.step === 'idle' && shownStep.current !== 'idle';
    shownStep.current = wizardState.step;
    if (ended && wizardState !== initialState) focusLateArrival(startButton.current);
  }, [wizardState, initialState]);

  return (
    <>
      {wizardState.step === 'completion_pending' ? (
        <EmailChangeCompletionPendingNotice wizardState={wizardState} />
      ) : completionState ? (
        <EmailChangeCompletedNotice completionState={completionState} onDismiss={wizard.dismissCompletion} />
      ) : null}

      {/* A refused start, or a code refused so often that the server ended the change. */}
      {wizardState.step === 'idle' && <ErrorText>{formError}</ErrorText>}

      <EmailSummary
        email={wizard.currentEmail}
        action={
          wizardState.step === 'idle' ? (
            <Button
              variant="outline"
              ref={startButton}
              type="button"
              onClick={wizard.handleStartFlow}
              pending={wizard.isStarting}
              disabled={!wizard.currentEmail}
            >
              {wizard.isStarting ? 'Startet…' : EMAIL_START}
            </Button>
          ) : null
        }
      />

      {wizardState.step !== 'idle' && wizardState.step !== 'completion_pending' ? (
        <>
          <EmailChangeStepIndicator currentStep={wizardState.step} />

          <ErrorText>{formError}</ErrorText>

          {wizardState.step === 'enter_new' ? (
            <EnterNewEmailStep wizard={wizard} />
          ) : (
            <VerifyEmailStep key={wizardState.step} wizard={wizard} />
          )}
        </>
      ) : null}
    </>
  );
}
