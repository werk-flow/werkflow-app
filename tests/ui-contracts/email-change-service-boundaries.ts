import type { EmailChangeActionResult, EmailChangeWizardState } from '@/lib/settings/email-change.types';
import { holdWrite, unexpectedWrite } from './held-write-boundary';

type EmailChangeActions = typeof import('@/lib/settings/email-change-actions');

declare global {
  interface Window {
    allowEmailRestart?: boolean;
    cancelDuringEmailDelivery?: boolean;
  }
}

// A refusal reads the same challenge again. Only issuing another code moves its deadlines.
const sentAt = Date.now();

/** The state the server answers for a step. */
export function emailChangeState(step: EmailChangeWizardState['step']): EmailChangeWizardState {
  const waits = step === 'verify_current' || step === 'verify_new';
  const resendAt = waits ? new Date(sentAt + 60_000).toISOString() : null;
  const expiresAt = waits ? new Date(sentAt + 10 * 60 * 1000).toISOString() : null;
  return {
    step,
    currentEmail: 'alt@example.test',
    newEmail: step === 'verify_new' || step === 'completion_pending' ? 'neu@example.test' : null,
    currentOtpExpiresAt: expiresAt,
    currentOtpResendAvailableAt: resendAt,
    currentEmailVerifiedExpiresAt: step === 'enter_new' ? new Date(sentAt + 600_000).toISOString() : null,
    newEmailOtpExpiresAt: expiresAt,
    newEmailResendAvailableAt: resendAt,
  };
}

/**
 * Both checks of a code wait for the spec. It refuses with `code`, `fault`, `attempts`, which ends the change,
 * or `pending`: the new address is asked for, but not confirmed.
 */
async function checkCode(
  step: 'verify_current' | 'verify_new',
  code: string,
): Promise<EmailChangeActionResult> {
  const refusal = await holdWrite(step, code);
  if (window.allowEmailRestart && step === 'verify_current' && refusal === null)
    return { success: true, state: emailChangeState('enter_new') };
  const prefix = step === 'verify_new' ? 'new_email_' : '';
  if (refusal === 'code')
    return { success: false, error: `${prefix}invalid_code`, state: emailChangeState(step) };
  if (refusal === 'attempts')
    return { success: false, error: `${prefix}too_many_attempts`, state: emailChangeState('idle') };
  if (refusal === 'pending')
    return { success: false, error: 'completion_pending', state: emailChangeState('completion_pending') };
  if (refusal === 'fault')
    return { success: false, error: 'unexpected_error', state: emailChangeState(step) };
  return unexpectedWrite();
}

export const verifyCurrentEmailChangeOtp: EmailChangeActions['verifyCurrentEmailChangeOtp'] = (code) =>
  checkCode('verify_current', code);
export const verifyNewEmailChangeOtp: EmailChangeActions['verifyNewEmailChangeOtp'] = (code) =>
  checkCode('verify_new', code);
/** The start of a change waits for the spec too. It refuses with `cooldown`. */
export const requestCurrentEmailChangeOtp: EmailChangeActions['requestCurrentEmailChangeOtp'] = async () => {
  const refusal = await holdWrite('start', null);
  if (window.allowEmailRestart && refusal === null)
    return { success: true, state: emailChangeState('verify_current') };
  if (refusal === 'cooldown') return { success: false, error: 'cooldown', state: emailChangeState('idle') };
  return unexpectedWrite();
};
export const resetEmailChangeWizard: EmailChangeActions['resetEmailChangeWizard'] = async () => {
  if (!window.allowEmailRestart || (await holdWrite('cancel', null)) !== null) return unexpectedWrite();
  return { success: true, state: emailChangeState('idle') };
};
export const savePendingNewEmailVerification: EmailChangeActions['savePendingNewEmailVerification'] = async (
  email,
) => {
  if (!window.allowEmailRestart) return unexpectedWrite();
  const refusal = await holdWrite('save', email);
  if (refusal === null) {
    const state = window.cancelDuringEmailDelivery
      ? emailChangeState('idle')
      : { ...emailChangeState('verify_new'), newEmail: email };
    return { success: true, state };
  }
  if (refusal === 'expired')
    return { success: false, error: 'verification_window_expired', state: emailChangeState('idle') };
  if (refusal === 'fault')
    return { success: false, error: 'unexpected_error', state: emailChangeState('enter_new') };
  return unexpectedWrite();
};
export const touchPendingNewEmailVerification = unexpectedWrite;
