'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo, useState } from 'react';
import { useForm, useWatch, type Control, type UseFormReturn } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { Form, FormField } from '@/components/ui/form';
import { PasswordInput } from '@/components/ui/password-input';
import {
  getPasswordConfirmationError,
  getPasswordRequirements,
  getPasswordStrengthLevel,
  passwordWithConfirmationSchema,
  type PasswordRequirementFlags,
  type PasswordWithConfirmationValues,
} from '@/lib/validation/password';

import { PasswordRequirements } from './PasswordRequirements';
import { PasswordStrengthMeter } from './PasswordStrengthMeter';

type NewPasswordFieldsFormProps = {
  formError?: string | null;
  onSubmit: (values: PasswordWithConfirmationValues) => Promise<void> | void;
} & (
  | { footer: React.ReactElement }
  | { isSubmitting: boolean; submitLabel: string; submittingLabel: string }
);

function NewPasswordField({
  form,
  strengthLevel,
  requirements,
  inSettings,
  clearValidationError,
}: {
  form: UseFormReturn<PasswordWithConfirmationValues>;
  strengthLevel: number;
  requirements: PasswordRequirementFlags;
  inSettings: boolean;
  clearValidationError: () => void;
}) {
  return (
    <FormField
      control={form.control}
      name="password"
      render={({ field, fieldState }) => (
        // The checklist shows each unmet requirement while typing; a submit marks the field too.
        <Field
          {...(inSettings && { density: 'form' })}
          label="Neues Passwort"
          required
          error={form.formState.isSubmitted ? fieldState.error?.message : undefined}
        >
          <PasswordInput
            {...field}
            autoComplete="new-password"
            placeholder="Neues Passwort"
            onChange={(event) => {
              clearValidationError();
              field.onChange(event);
            }}
          />
          <PasswordStrengthMeter className="mt-2" level={strengthLevel} />
          <PasswordRequirements className="mt-2" requirements={requirements} />
        </Field>
      )}
    />
  );
}

function ConfirmPasswordField({
  control,
  inSettings,
  clearValidationError,
}: {
  control: Control<PasswordWithConfirmationValues>;
  inSettings: boolean;
  clearValidationError: () => void;
}) {
  return (
    <FormField
      control={control}
      name="confirmPassword"
      render={({ field, fieldState }) => (
        <Field
          {...(inSettings && { density: 'form' })}
          label="Passwort bestätigen"
          required
          error={fieldState.error?.message}
        >
          <PasswordInput
            {...field}
            autoComplete="new-password"
            placeholder="Passwort wiederholen"
            onChange={(event) => {
              clearValidationError();
              field.onChange(event);
            }}
          />
        </Field>
      )}
    />
  );
}

export function NewPasswordFieldsForm(props: NewPasswordFieldsFormProps) {
  const { formError, onSubmit } = props;
  const [validationError, setValidationError] = useState<string | null>(null);

  const form = useForm<PasswordWithConfirmationValues>({
    resolver: zodResolver(passwordWithConfirmationSchema),
    mode: 'onChange',
    defaultValues: {
      password: '',
      confirmPassword: '',
    },
  });

  const passwordValue =
    useWatch({
      control: form.control,
      name: 'password',
    }) ?? '';
  const requirements = useMemo(() => getPasswordRequirements(passwordValue), [passwordValue]);
  const strengthLevel = useMemo(() => getPasswordStrengthLevel(passwordValue), [passwordValue]);
  const displayError = validationError ?? formError ?? null;

  function clearValidationError() {
    if (validationError) {
      setValidationError(null);
    }
  }

  const handleSubmit = form.handleSubmit(async (values) => {
    setValidationError(null);

    const confirmationError = getPasswordConfirmationError(values);
    if (confirmationError) {
      setValidationError(confirmationError);
      return;
    }

    await onSubmit(values);
  });

  return (
    <Form {...form}>
      <form className="grid gap-4" method="post" onSubmit={handleSubmit}>
        <NewPasswordField
          form={form}
          strengthLevel={strengthLevel}
          requirements={requirements}
          inSettings={'footer' in props}
          clearValidationError={clearValidationError}
        />

        <ConfirmPasswordField
          control={form.control}
          inSettings={'footer' in props}
          clearValidationError={clearValidationError}
        />

        <ErrorText>{displayError}</ErrorText>

        {'footer' in props ? (
          props.footer
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:justify-between">
            <Button className="w-full" type="submit" pending={props.isSubmitting}>
              {props.isSubmitting ? props.submittingLabel : props.submitLabel}
            </Button>
          </div>
        )}
      </form>
    </Form>
  );
}
