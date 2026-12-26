'use client';

import { useLayoutEffect, useRef } from 'react';

import { AccountSecurityCard, AccountSecurityPanel } from '@/components/settings/account-security-parts';
import { EmailChangeStepIndicator } from '@/components/settings/email-change-step-indicator';
import {
  EmailChangeCompletedNotice,
  EmailChangeCompletionPendingNotice,
} from '@/components/settings/email-change-status-panels';
import {
  EnterNewEmailStep,
  VerifyCurrentEmailStep,
  VerifyNewEmailStep,
} from '@/components/settings/email-change-steps';
import { useEmailChangeWizard } from '@/components/settings/use-email-change-wizard';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { type EmailChangeWizardState } from '@/lib/settings/email-change.types';
import { focusLateArrival } from '@/lib/ui/focus-on-mount';

type EmailChangeCardProps = {
  initialState: EmailChangeWizardState;
};

export function EmailChangeCard({ initialState }: EmailChangeCardProps) {
  const wizard = useEmailChangeWizard(initialState);
  const { wizardState, completionState, formError } = wizard;
  const startButton = useRef<HTMLButtonElement>(null);
  const shownStep = useRef(wizardState.step);

  // The person's own action ended the steps, and the control that had the focus is gone with them.
  // A page that opens and a refreshed one (`initialState`) keep their focus.
  useLayoutEffect(() => {
    const ended = wizardState.step === 'idle' && shownStep.current !== 'idle';
    shownStep.current = wizardState.step;
    if (ended && wizardState !== initialState) focusLateArrival(startButton.current);
  }, [wizardState, initialState]);

  return (
    <AccountSecurityCard card="email">
      {wizardState.step === 'completion_pending' ? (
        <EmailChangeCompletionPendingNotice wizardState={wizardState} />
      ) : completionState ? (
        <EmailChangeCompletedNotice completionState={completionState} onDismiss={wizard.dismissCompletion} />
      ) : null}

      {/* A refused start, or a code refused so often that the server ended the change. */}
      {wizardState.step === 'idle' && <ErrorText>{formError}</ErrorText>}

      <AccountSecurityPanel
        card="email"
        value={wizard.currentEmail || '—'}
        action={
          wizardState.step === 'idle' ? (
            <Button
              ref={startButton}
              type="button"
              onClick={wizard.handleStartFlow}
              pending={wizard.isStarting}
              disabled={!wizard.currentEmail}
            >
              {wizard.isStarting ? 'Startet…' : 'E-Mail-Adresse ändern'}
            </Button>
          ) : null
        }
      />

      {wizardState.step !== 'idle' && wizardState.step !== 'completion_pending' ? (
        <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <EmailChangeStepIndicator currentStep={wizardState.step} isComplete={completionState !== null} />

          <div className="space-y-5 rounded-lg border bg-background p-5">
            <ErrorText>{formError}</ErrorText>

            {wizardState.step === 'verify_current' ? <VerifyCurrentEmailStep wizard={wizard} /> : null}

            {wizardState.step === 'enter_new' ? <EnterNewEmailStep wizard={wizard} /> : null}

            {wizardState.step === 'verify_new' ? <VerifyNewEmailStep wizard={wizard} /> : null}
          </div>
        </div>
      ) : null}
    </AccountSecurityCard>
  );
}
