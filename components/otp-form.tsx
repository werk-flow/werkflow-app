'use client';

import { PlainButton } from '@/components/ui/plain-button';
import { useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { StandaloneTitle } from '@/components/shared/standalone-screen';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { useCodeFailure } from '@/hooks/use-code-failure';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { redeemSignInInvite } from '@/lib/invites/otp-redemption';
import { isRejectedSignInLink } from '@/lib/auth/identity-errors';
import { withReturnPath } from '@/lib/auth/return-path';
import { loadDocument } from '@/lib/navigation/document-load';
import { useOtpResend } from '@/components/use-otp-form-resend';

type OTPFormProps = React.ComponentProps<typeof Card> & {
  email: string;
  inviteCode?: string | undefined;
  returnPath?: string | null;
};

/** The address as the form shows it: at most three characters of the local part, then "***". */
function maskOtpEmail(email: string): string {
  const [localPart, domain] = email.split('@');
  if (!localPart || !domain) {
    return email;
  }
  const obfuscatedLocal = localPart.length <= 3 ? `${localPart[0] ?? ''}***` : `${localPart.slice(0, 3)}***`;
  return `${obfuscatedLocal}@${domain}`;
}

/** Verifies the code, stores the session, then redeems a pending invite or opens the app. */
async function verifyOtpCode({
  supabase,
  email,
  inviteCode,
  returnPath,
  sanitizedCode,
  refuseCode,
  setFormError,
}: {
  supabase: ReturnType<typeof createSupabaseBrowserClient>;
  email: string;
  inviteCode: string | undefined;
  returnPath: string | null;
  sanitizedCode: string;
  refuseCode: (message: string) => void;
  setFormError: (message: string | null) => void;
}): Promise<void> {
  try {
    const {
      data: { session },
      error,
    } = await supabase.auth.verifyOtp({
      email,
      token: sanitizedCode,
      type: 'email',
    });

    // A rate limit or an outage says nothing about the code.
    if (error?.status === 429) {
      setFormError('Zu viele Versuche. Bitte warte etwas und versuche es dann erneut.');
      return;
    }
    if (error && !isRejectedSignInLink(error)) throw error;
    if (!session) {
      refuseCode('Der Code ist ungültig oder abgelaufen. Bitte versuche es erneut.');
      return;
    }

    await fetch('/auth/callback', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        event: 'SIGNED_IN',
        session,
      }),
    });

    // Note: Profile is automatically created by database trigger on auth.users INSERT
    // The trigger extracts first_name and last_name from user_metadata

    // If there's an invite code, redeem it via server action to ensure proper auth context
    if (await redeemSignInInvite(supabase, inviteCode, session.user.user_metadata)) {
      return untilPageLeaves();
    }

    // A full load, as after the login form: the app starts with the fonts this page has cached.
    loadDocument(withReturnPath('/', returnPath));
    return untilPageLeaves();
  } catch {
    setFormError('Es ist ein unerwarteter Fehler aufgetreten. Bitte versuche es erneut.');
  }
}

function OtpCodeField({
  code,
  setCode,
  error,
}: {
  code: string;
  setCode: (code: string) => void;
  error: string | null;
}) {
  return (
    <Field
      label="Verifizierungscode"
      htmlFor="otp"
      description="Bitte gib den sechsstelligen Code ein, um dein Konto zu bestätigen."
      error={error}
    >
      <InputOTP
        value={code}
        onChange={setCode}
        maxLength={6}
        className="tabular-nums text-lg"
        pattern="[0-9]*"
      >
        <InputOTPGroup className="gap-2.5 *:data-[slot=input-otp-slot]:rounded-md *:data-[slot=input-otp-slot]:border">
          <InputOTPSlot index={0} />
          <InputOTPSlot index={1} />
          <InputOTPSlot index={2} />
          <InputOTPSlot index={3} />
          <InputOTPSlot index={4} />
          <InputOTPSlot index={5} />
        </InputOTPGroup>
      </InputOTP>
    </Field>
  );
}

function OtpResendPrompt({ resendCooldown, isResending, handleResend }: ReturnType<typeof useOtpResend>) {
  return (
    <p className="text-center text-sm text-muted-foreground">
      Code nicht erhalten?{' '}
      {resendCooldown > 0 ? (
        <span className="whitespace-nowrap text-muted-foreground">
          Erneut senden in {resendCooldown}
          {'\u202F'}s
        </span>
      ) : (
        <PlainButton
          type="button"
          onClick={handleResend}
          disabled={isResending}
          className="text-primary-text underline-offset-4 hover:underline"
        >
          {isResending ? 'Sende erneut…' : 'Erneut senden'}
        </PlainButton>
      )}
    </p>
  );
}

export function OTPForm({ email, inviteCode, returnPath = null, className, ...props }: OTPFormProps) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [code, setCode] = useState('');
  const { codeError, formError, refuseCode, clearCodeError, setFormError } = useCodeFailure('otp', code);
  const { run: runSubmit, isPending: isSubmitting } = usePendingTask();
  const { resendCooldown, isResending, handleResend } = useOtpResend({
    supabase,
    email,
    setFormError,
  });

  const maskedEmail = maskOtpEmail(email);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const sanitizedCode = code.replace(/\D/g, '');
    if (sanitizedCode.length !== 6) {
      refuseCode('Bitte gib den vollständigen sechsstelligen Code ein.');
      return;
    }

    await runSubmit(() =>
      verifyOtpCode({ supabase, email, inviteCode, returnPath, sanitizedCode, refuseCode, setFormError }),
    );
  }
  return (
    <Card className={className} {...props}>
      <CardHeader>
        <StandaloneTitle>Verifizierungscode eingeben</StandaloneTitle>
        <CardDescription>Wir haben einen sechsstelligen Code an {maskedEmail} gesendet.</CardDescription>
      </CardHeader>
      <CardContent>
        <form method="post" onSubmit={handleSubmit}>
          <div className="flex flex-col gap-6">
            <OtpCodeField
              code={code}
              setCode={(value) => {
                setCode(value);
                clearCodeError();
              }}
              error={codeError}
            />

            <ErrorText>{formError}</ErrorText>

            <div className="flex flex-col gap-4">
              <Button type="submit" disabled={isSubmitting} className="w-full">
                {isSubmitting ? 'Überprüfung läuft…' : 'Code bestätigen'}
              </Button>
              <OtpResendPrompt
                resendCooldown={resendCooldown}
                isResending={isResending}
                handleResend={handleResend}
              />
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
