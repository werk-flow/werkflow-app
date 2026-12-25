'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useRouter } from 'next/navigation';
import { z } from '@/lib/zod';

import { redeemOtpInvite } from '@/lib/invites/otp-redemption';
import { StandaloneActions, StandaloneFields } from '@/components/shared/standalone-form';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Form, FormField } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { withReturnPath } from '@/lib/auth/return-path';
import { openVerificationStep } from '@/lib/auth/verification-step';
import { loadDocument } from '@/lib/navigation/document-load';

const loginSchema = z.object({
  email: z.string().email('Bitte gib eine gültige E-Mail-Adresse ein.'),
  password: z.string().min(1, 'Bitte gib dein Passwort ein.'),
});

type LoginValues = z.infer<typeof loginSchema>;

/** Signs in, resends the verification code to an unconfirmed address, and redeems an invite. */
async function submitLogin({
  supabase,
  router,
  values,
  inviteCode,
  returnPath,
  setFormError,
}: {
  supabase: ReturnType<typeof createSupabaseBrowserClient>;
  router: ReturnType<typeof useRouter>;
  values: LoginValues;
  inviteCode: string;
  returnPath: string | null;
  setFormError: (message: string | null) => void;
}): Promise<void> {
  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: values.email,
      password: values.password,
    });

    if (error) {
      const errorMessage = error.message?.toLowerCase() ?? '';
      if (errorMessage.includes('email not confirmed') || errorMessage.includes('email_not_confirmed')) {
        const { error: resendError } = await supabase.auth.resend({
          type: 'signup',
          email: values.email,
        });

        if (!resendError && (await openVerificationStep(router, values.email, inviteCode, returnPath))) {
          router.refresh();
          return untilPageLeaves();
        }
        setFormError('E-Mail nicht verifiziert. Bitte überprüfe dein Postfach oder versuche es erneut.');
        return;
      }

      setFormError('Anmeldung fehlgeschlagen. Bitte überprüfe deine Zugangsdaten.');
      return;
    }

    if (data.session) {
      await fetch('/auth/callback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          event: 'SIGNED_IN',
          session: data.session,
        }),
      });

      if (inviteCode && (await redeemOtpInvite(supabase, inviteCode))) return untilPageLeaves();
    }

    // A full load: `font-display: optional` decides once per document, so the app starts with the fonts
    // this page has cached by now, never with the fallback this page may have drawn.
    // `/` checks the opened page again and sends the person there, or to the gate that comes first.
    loadDocument(withReturnPath('/', returnPath));
    return untilPageLeaves();
  } catch {
    // A rejected request (network) must not leave the button spinning.
    setFormError('Anmeldung fehlgeschlagen. Bitte versuche es erneut.');
  }
}

interface LoginFormProps {
  successMessage?: string | undefined;
  inviteCode?: string;
  returnPath?: string | null;
}

export function LoginForm({ successMessage, inviteCode = '', returnPath = null }: LoginFormProps) {
  const router = useRouter();
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [formError, setFormError] = useState<string | null>(null);
  const { run: runSubmit, isPending: isSubmitting } = usePendingTask();

  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const handleSubmit = form.handleSubmit(async (values) => {
    setFormError(null);

    await runSubmit(() => submitLogin({ supabase, router, values, inviteCode, returnPath, setFormError }));
  });

  return (
    <Form {...form}>
      {/* method="post" guards the pre-hydration fallback: a native GET submit
          would put the credentials into the URL and server logs. */}
      <form method="post" onSubmit={handleSubmit}>
        <StandaloneFields>
          {successMessage ? (
            <div className="rounded-lg bg-success-soft p-3 text-sm text-success-soft-foreground">
              {successMessage}
            </div>
          ) : null}

          <FormField
            control={form.control}
            name="email"
            render={({ field, fieldState }) => (
              <Field density="form" label="E-Mail" required error={fieldState.error?.message}>
                <Input {...field} type="email" autoComplete="email" placeholder="beispiel@firma.de" />
              </Field>
            )}
          />

          <FormField
            control={form.control}
            name="password"
            render={({ field, fieldState }) => (
              <div className="grid grid-cols-1 gap-1.5">
                <Field density="form" label="Passwort" required error={fieldState.error?.message}>
                  <PasswordInput {...field} autoComplete="current-password" />
                </Field>
                <Button asChild variant="link" className="justify-self-end px-0">
                  <Link href="/forgot-password">Passwort vergessen?</Link>
                </Button>
              </div>
            )}
          />
        </StandaloneFields>
        <StandaloneActions error={formError}>
          <Button size="form-submit" disabled={isSubmitting} aria-busy={isSubmitting} type="submit">
            {isSubmitting ? 'Anmeldung läuft…' : 'Anmelden'}
          </Button>
        </StandaloneActions>
      </form>
    </Form>
  );
}
