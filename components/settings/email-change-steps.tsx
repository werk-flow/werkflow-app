'use client';

import { CODE_FIELD_ID } from '@/components/settings/email-change-wizard-state';
import { type EmailChangeWizard } from '@/components/settings/use-email-change-wizard';
import { FormStep, FormStepActions } from '@/components/shared/form-steps';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { FormField } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { InputOTP, InputOTPGroup } from '@/components/ui/input-otp';

function CancelChange({ wizard, disabled = false }: { wizard: EmailChangeWizard; disabled?: boolean }) {
  return (
    <Button
      type="button"
      variant="outline"
      onClick={wizard.handleResetFlow}
      pending={wizard.isResetting}
      disabled={disabled}
    >
      {wizard.isResetting ? 'Wird abgebrochen…' : 'E-Mail-Änderung abbrechen'}
    </Button>
  );
}

function CodeDeadline({ wizard, current }: { wizard: EmailChangeWizard; current: boolean }) {
  const { timers, isResetting } = wizard;
  const expiry = current ? timers.currentOtpExpiryCountdown : timers.newEmailOtpExpiryCountdown;
  const locked = current ? timers.currentOtpResendLocked : timers.newEmailResendLocked;
  const countdown = current ? timers.currentOtpCountdown : timers.newEmailResendCountdown;
  const resending = current ? wizard.isCurrentOtpResending : wizard.isNewEmailOtpResending;
  return (
    <div className="text-xs text-muted-foreground">
      Code gültig für {expiry ?? '00:00'}{' '}
      <Button
        type="button"
        variant="link"
        size="sm"
        onClick={current ? wizard.handleResendCurrentEmailCode : wizard.handleResendNewEmailCode}
        disabled={isResetting || resending || locked}
      >
        {resending
          ? 'Code wird erneut gesendet…'
          : locked
            ? `Erneut senden in ${countdown}`
            : 'Code erneut senden'}
      </Button>
    </div>
  );
}

/** Both inboxes use one named input. The code, deadlines and requests belong to the active step. */
export function VerifyEmailStep({ wizard }: { wizard: EmailChangeWizard }) {
  const { currentEmail, pendingNewEmail, isResetting } = wizard;
  const current = wizard.wizardState.step === 'verify_current';
  const resending = current ? wizard.isCurrentOtpResending : wizard.isNewEmailOtpResending;
  const submitting = current ? wizard.isCurrentOtpSubmitting : wizard.isNewEmailOtpSubmitting;
  const verify = current ? wizard.handleVerifyCurrentEmailCode : wizard.handleVerifyNewEmailCode;
  return (
    <FormStep
      onSubmit={(event) => {
        event.preventDefault();
        void verify();
      }}
    >
      <div className="wrap-anywhere">
        <p className="text-action font-semibold">
          {current ? 'Schritt 1: Aktuelle E-Mail bestätigen' : 'Schritt 3: Neue E-Mail-Adresse bestätigen'}
        </p>
        <p className="text-sm text-muted-foreground">
          Wir haben einen sechsstelligen Code an{' '}
          <span className="font-medium text-foreground">{current ? currentEmail : pendingNewEmail}</span>{' '}
          gesendet.{' '}
          {current
            ? 'Gib ihn hier ein, um den Änderungsprozess zu starten.'
            : 'Erst nach dieser Bestätigung wird die Adresse für dein Konto übernommen.'}
        </p>
      </div>
      {!current && (
        <div className="text-sm wrap-anywhere">
          <p className="font-medium">Verlauf</p>
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">{currentEmail}</span> wird nach erfolgreicher
            Bestätigung zu <span className="font-medium text-foreground">{pendingNewEmail}</span>.
          </p>
        </div>
      )}
      <Field
        density="form"
        label="Bestätigungscode"
        htmlFor={CODE_FIELD_ID}
        required
        error={wizard.codeError}
      >
        <InputOTP
          value={current ? wizard.currentOtpCode : wizard.newEmailOtpCode}
          onChange={current ? wizard.setCurrentOtpCode : wizard.setNewEmailOtpCode}
          maxLength={6}
          pattern="[0-9]*"
        >
          <InputOTPGroup sixDigits />
        </InputOTP>
        <CodeDeadline wizard={wizard} current={current} />
      </Field>
      <FormStepActions>
        <CancelChange wizard={wizard} disabled={submitting || resending} />
        <Button type="submit" size="form-submit" pending={submitting} disabled={isResetting}>
          {current
            ? submitting
              ? 'Code wird geprüft…'
              : 'Code bestätigen'
            : submitting
              ? 'Neue Adresse wird bestätigt…'
              : 'Neue E-Mail-Adresse bestätigen'}
        </Button>
      </FormStepActions>
    </FormStep>
  );
}

export function EnterNewEmailStep({ wizard }: { wizard: EmailChangeWizard }) {
  const { emailForm, isResetting, isSavingNewEmail, handleSubmitNewEmail } = wizard;
  const { currentEmailVerificationWindowCountdown, currentEmailVerificationWindowExpired } = wizard.timers;
  const intro = (
    <div>
      <p className="text-action font-semibold">Schritt 2: Neue E-Mail-Adresse eingeben</p>
      <p className="text-sm text-muted-foreground">
        Deine aktuelle Adresse wurde bestätigt. Hinterlege jetzt die neue E-Mail-Adresse. Das Zeitfenster
        bleibt noch{' '}
        <span className="font-medium text-foreground">
          {currentEmailVerificationWindowCountdown ?? '00:00'}
        </span>{' '}
        aktiv.
      </p>
    </div>
  );
  if (currentEmailVerificationWindowExpired)
    return (
      <>
        {intro}
        <ErrorText>
          Das Zeitfenster für diesen Schritt ist abgelaufen. Bitte brich die E-Mail-Änderung ab und starte sie
          erneut.
        </ErrorText>
        <FormStepActions>
          <CancelChange wizard={wizard} />
        </FormStepActions>
      </>
    );
  return (
    <FormStep onSubmit={handleSubmitNewEmail}>
      {intro}
      <FormField
        control={emailForm.control}
        name="email"
        render={({ field, fieldState }) => (
          <Field density="form" label="Neue E-Mail-Adresse" required error={fieldState.error?.message}>
            <Input
              type="email"
              autoComplete="email"
              placeholder="beispiel@firma.de"
              ref={field.ref}
              name={field.name}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              disabled={field.disabled}
            />
          </Field>
        )}
      />
      <FormStepActions>
        <CancelChange wizard={wizard} disabled={isSavingNewEmail} />
        <Button type="submit" size="form-submit" pending={isSavingNewEmail} disabled={isResetting}>
          {isSavingNewEmail ? 'Neue Adresse wird vorbereitet…' : 'Weiter zur Bestätigung'}
        </Button>
      </FormStepActions>
    </FormStep>
  );
}
