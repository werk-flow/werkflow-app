'use client';

import { FormStep, FormStepActions } from '@/components/shared/form-steps';
import { type UseFormReturn } from 'react-hook-form';

import { type CurrentPasswordValues } from '@/components/settings/use-password-change-flow';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { FormField } from '@/components/ui/form';
import { PasswordInput } from '@/components/ui/password-input';

type VerifyCurrentPasswordStepProps = {
  primary: boolean;
  currentPasswordForm: UseFormReturn<CurrentPasswordValues>;
  isCurrentPasswordSubmitting: boolean;
  isForgotPasswordRedirecting: boolean;
  onCurrentPasswordSubmit: (event?: React.BaseSyntheticEvent) => Promise<void>;
  handleForgotPassword: () => Promise<void>;
  resetFlow: () => void;
};

export function VerifyCurrentPasswordStep({
  primary,
  currentPasswordForm,
  isCurrentPasswordSubmitting,
  isForgotPasswordRedirecting,
  onCurrentPasswordSubmit,
  handleForgotPassword,
  resetFlow,
}: VerifyCurrentPasswordStepProps) {
  return (
    <FormStep onSubmit={onCurrentPasswordSubmit}>
      <div>
        <p className="text-action font-semibold">Schritt 1: Aktuelles Passwort eingeben</p>
        <p className="text-sm text-muted-foreground">
          Gib zuerst dein aktuelles Passwort ein. Wenn du es nicht mehr weißt, kannst du den normalen
          Zurücksetzen-Flow verwenden.
        </p>
      </div>

      <FormField
        control={currentPasswordForm.control}
        name="currentPassword"
        render={({ field, fieldState }) => (
          <Field density="form" label="Aktuelles Passwort" required error={fieldState.error?.message}>
            <PasswordInput
              placeholder="Aktuelles Passwort"
              autoComplete="current-password"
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

      <p className="text-sm text-muted-foreground">
        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={handleForgotPassword}
          disabled={isCurrentPasswordSubmitting}
          pending={isForgotPasswordRedirecting}
        >
          {isForgotPasswordRedirecting ? 'Weiterleitung…' : 'Passwort vergessen?'}
        </Button>{' '}
        Wenn du dein aktuelles Passwort nicht mehr kennst, melden wir dich ab. Danach kannst du dir per E-Mail
        einen Link senden lassen und dein Passwort darüber zurücksetzen.
      </p>

      <FormStepActions>
        <Button
          type="button"
          variant="outline"
          onClick={resetFlow}
          disabled={isCurrentPasswordSubmitting || isForgotPasswordRedirecting}
        >
          Abbrechen
        </Button>
        <Button
          type="submit"
          size={primary ? 'form-submit' : 'default'}
          variant={primary ? 'default' : 'outline'}
          disabled={isForgotPasswordRedirecting}
          pending={isCurrentPasswordSubmitting}
        >
          {isCurrentPasswordSubmitting ? 'Wird geprüft…' : 'Weiter'}
        </Button>
      </FormStepActions>
    </FormStep>
  );
}
