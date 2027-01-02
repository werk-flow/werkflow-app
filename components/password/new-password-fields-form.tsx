'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo, useState } from 'react';
import { useForm, useWatch, type Control, type UseFormReturn } from 'react-hook-form';

import { StandaloneActions, StandaloneFields } from '@/components/shared/standalone-form';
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
  clearValidationError,
}: {
  form: UseFormReturn<PasswordWithConfirmationValues>;
  strengthLevel: number;
  requirements: PasswordRequirementFlags;
  clearValidationError: () => void;
}) {
  return (
    <FormField
      control={form.control}
      name="password"
      render={({ field, fieldState }) => (
        // The checklist shows each unmet requirement while typing; a submit marks the field too.
        <Field
          density="form"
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
  clearValidationError,
}: {
  control: Control<PasswordWithConfirmationValues>;
  clearValidationError: () => void;
}) {
  return (
    <FormField
      control={control}
      name="confirmPassword"
      render={({ field, fieldState }) => (
        <Field density="form" label="Passwort bestätigen" required error={fieldState.error?.message}>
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

  const fields = (
    <>
      <NewPasswordField
        form={form}
        strengthLevel={strengthLevel}
        requirements={requirements}
        clearValidationError={clearValidationError}
      />
      <ConfirmPasswordField control={form.control} clearValidationError={clearValidationError} />
    </>
  );

  return (
    <Form {...form}>
      {'footer' in props ? (
        <form className="grid gap-4" method="post" onSubmit={handleSubmit}>
          {fields}
          <ErrorText>{displayError}</ErrorText>
          {props.footer}
        </form>
      ) : (
        <form method="post" onSubmit={handleSubmit}>
          <StandaloneFields>{fields}</StandaloneFields>
          <StandaloneActions error={displayError}>
            <Button size="form-submit" type="submit" pending={props.isSubmitting}>
              {props.isSubmitting ? props.submittingLabel : props.submitLabel}
            </Button>
          </StandaloneActions>
        </form>
      )}
    </Form>
  );
}
