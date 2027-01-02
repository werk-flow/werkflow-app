'use client';

import { useMemo, useState } from 'react';

import {
  CODE_ACTION,
  CODE_HELP,
  CODE_LABEL,
  CODE_RESEND_QUESTION,
  CODE_TITLE,
  codeLead,
  codeResendWait,
} from '@/components/auth/entry-words';
import { StandaloneActions, StandaloneFields, StandaloneForm } from '@/components/shared/standalone-form';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { InputOTP, InputOTPGroup } from '@/components/ui/input-otp';
import { useCodeFailure } from '@/hooks/use-code-failure';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';
import { redeemSignInInvite } from '@/lib/invites/otp-redemption';
import { isRejectedSignInLink } from '@/lib/auth/identity-errors';
import { withReturnPath } from '@/lib/auth/return-path';
import { loadDocument } from '@/lib/navigation/document-load';
import { useOtpResend } from '@/components/use-otp-form-resend';

type OTPFormProps = {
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
    <Field density="form" label={CODE_LABEL} htmlFor="otp" description={CODE_HELP} error={error}>
      <InputOTP value={code} onChange={setCode} maxLength={6} pattern="[0-9]*">
        <InputOTPGroup sixDigits />
      </InputOTP>
    </Field>
  );
}

/** The wait and the button share one height, so nothing below the code moves when the wait ends. */
function OtpResendPrompt({ resendCooldown, isResending, handleResend }: ReturnType<typeof useOtpResend>) {
  return (
    <div className="mt-4 flex min-h-11 flex-wrap items-center justify-center gap-x-1 text-sm text-muted-foreground md:min-h-9">
      {CODE_RESEND_QUESTION}
      {resendCooldown > 0 ? (
        <span className="whitespace-nowrap tabular-nums">{codeResendWait(resendCooldown)}</span>
      ) : (
        <Button
          type="button"
          variant="link"
          className="px-0"
          onClick={handleResend}
          aria-busy={isResending}
          disabled={isResending}
        >
          {isResending ? 'Sende erneut…' : 'Erneut senden'}
        </Button>
      )}
    </div>
  );
}

export function OTPForm({ email, inviteCode, returnPath = null }: OTPFormProps) {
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
    <StandaloneForm title={CODE_TITLE} description={codeLead(maskedEmail)}>
      <form method="post" onSubmit={handleSubmit}>
        <StandaloneFields>
          <OtpCodeField
            code={code}
            setCode={(value) => {
              setCode(value);
              clearCodeError();
            }}
            error={codeError}
          />
        </StandaloneFields>
        <StandaloneActions error={formError}>
          <Button size="form-submit" type="submit" disabled={isSubmitting} aria-busy={isSubmitting}>
            {isSubmitting ? 'Überprüfung läuft…' : CODE_ACTION}
          </Button>
        </StandaloneActions>
        <OtpResendPrompt
          resendCooldown={resendCooldown}
          isResending={isResending}
          handleResend={handleResend}
        />
      </form>
    </StandaloneForm>
  );
}
