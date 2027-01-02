'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo } from 'react';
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

/** The error type of a confirmation that differs from the new password. */
const MISMATCH = 'mismatch';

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
}: {
  form: UseFormReturn<PasswordWithConfirmationValues>;
  strengthLevel: number;
  requirements: PasswordRequirementFlags;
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
              field.onChange(event);
              // Only a submit compares the two, so the next edit of either withdraws its answer.
              if (form.getFieldState('confirmPassword').error?.type === MISMATCH)
                form.clearErrors('confirmPassword');
            }}
          />
          <PasswordStrengthMeter className="mt-2" level={strengthLevel} />
          <PasswordRequirements className="mt-2" requirements={requirements} />
        </Field>
      )}
    />
  );
}

function ConfirmPasswordField({ control }: { control: Control<PasswordWithConfirmationValues> }) {
  return (
    <FormField
      control={control}
      name="confirmPassword"
      render={({ field, fieldState }) => (
        <Field density="form" label="Passwort bestätigen" required error={fieldState.error?.message}>
          <PasswordInput {...field} autoComplete="new-password" placeholder="Passwort wiederholen" />
        </Field>
      )}
    />
  );
}

export function NewPasswordFieldsForm(props: NewPasswordFieldsFormProps) {
  const { onSubmit } = props;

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

  const handleSubmit = form.handleSubmit(async (values) => {
    const confirmationError = getPasswordConfirmationError(values);
    if (confirmationError) {
      form.setError('confirmPassword', { type: MISMATCH, message: confirmationError }, { shouldFocus: true });
      return;
    }

    await onSubmit(values);
  });

  // Nothing was sent for a confirmation that differs, so the answer to an earlier password says nothing here.
  const differs = form.formState.errors.confirmPassword?.type === MISMATCH;
  const formError = (!differs && props.formError) || null;

  const fields = (
    <>
      <NewPasswordField form={form} strengthLevel={strengthLevel} requirements={requirements} />
      <ConfirmPasswordField control={form.control} />
    </>
  );

  return (
    <Form {...form}>
      {'footer' in props ? (
        <form className="grid gap-4" method="post" onSubmit={handleSubmit}>
          {fields}
          <ErrorText>{formError}</ErrorText>
          {props.footer}
        </form>
      ) : (
        <form method="post" onSubmit={handleSubmit}>
          <StandaloneFields>{fields}</StandaloneFields>
          <StandaloneActions error={formError}>
            <Button size="form-submit" type="submit" pending={props.isSubmitting}>
              {props.isSubmitting ? props.submittingLabel : props.submitLabel}
            </Button>
          </StandaloneActions>
        </form>
      )}
    </Form>
  );
}
