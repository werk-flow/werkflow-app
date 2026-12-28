'use client';

import { useLayoutEffect, useRef, useState } from 'react';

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

function sameVerification(a: EmailChangeWizardState, b: EmailChangeWizardState) {
  return (
    a.step === b.step &&
    a.currentEmail === b.currentEmail &&
    a.newEmail === b.newEmail &&
    a.currentOtpExpiresAt === b.currentOtpExpiresAt &&
    a.newEmailOtpExpiresAt === b.newEmailOtpExpiresAt
  );
}

export function EmailChangeCard({ initialState, onActiveChange }: EmailChangeCardProps) {
  const [shown, setShown] = useState(initialState);
  const [session, setSession] = useState({ read: initialState, key: 0 });

  // A local step can be ahead of the last read. Keep its input on a matching refresh.
  // A replacement gets a fresh wizard so even late answers stay with the old code.
  if (session.read !== initialState) {
    setSession({
      read: initialState,
      key: sameVerification(initialState, shown) ? session.key : session.key + 1,
    });
  }
  return (
    <EmailChangeFlow
      key={session.key}
      initialState={initialState}
      onActiveChange={onActiveChange}
      onShown={setShown}
    />
  );
}

function EmailChangeFlow({
  initialState,
  onActiveChange,
  onShown,
}: {
  initialState: EmailChangeWizardState;
  onActiveChange: ((active: boolean) => void) | undefined;
  onShown: (state: EmailChangeWizardState) => void;
}) {
  const wizard = useEmailChangeWizard(initialState);
  const { wizardState, completionState, formError } = wizard;
  const startButton = useRef<HTMLButtonElement>(null);
  const shownStep = useRef(wizardState.step);

  // An action can report a replacement before the next page read, even when it refused the old code.
  const [codeOwner, setCodeOwner] = useState(wizardState);
  if (!sameVerification(codeOwner, wizardState)) {
    setCodeOwner(wizardState);
    wizard.setCurrentOtpCode('');
    wizard.setNewEmailOtpCode('');
  }

  // Both forms stay open. Only a step with a submit takes priority over the password form.
  const active =
    wizardState.step !== 'idle' &&
    wizardState.step !== 'completion_pending' &&
    !(wizardState.step === 'enter_new' && wizard.timers.currentEmailVerificationWindowExpired);
  useLayoutEffect(() => {
    onShown(wizardState);
    onActiveChange?.(active);
  }, [active, onActiveChange, onShown, wizardState]);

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
