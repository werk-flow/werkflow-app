import type { EmailChangeActionResult, EmailChangeWizardState } from '@/lib/settings/email-change.types';
import { holdWrite, unexpectedWrite } from './held-write-boundary';

type EmailChangeActions = typeof import('@/lib/settings/email-change-actions');

/** An email change that waits for the code of the current or of the new address, or none. */
export function emailChangeState(step: 'idle' | 'verify_current' | 'verify_new'): EmailChangeWizardState {
  const sentAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  return {
    step,
    currentEmail: 'alt@example.test',
    newEmail: step === 'verify_new' ? 'neu@example.test' : null,
    currentOtpExpiresAt: expiresAt,
    currentOtpResendAvailableAt: sentAt,
    currentEmailVerifiedExpiresAt: null,
    newEmailOtpExpiresAt: expiresAt,
    newEmailResendAvailableAt: sentAt,
  };
}

/** Both checks of a code wait for the spec. It refuses with `code`, `fault` or `attempts`, which ends the change. */
async function checkCode(
  step: 'verify_current' | 'verify_new',
  code: string,
): Promise<EmailChangeActionResult> {
  const refusal = await holdWrite(step, code);
  const prefix = step === 'verify_new' ? 'new_email_' : '';
  if (refusal === 'code')
    return { success: false, error: `${prefix}invalid_code`, state: emailChangeState(step) };
  if (refusal === 'attempts')
    return { success: false, error: `${prefix}too_many_attempts`, state: emailChangeState('idle') };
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
  if (refusal === 'cooldown') return { success: false, error: 'cooldown', state: emailChangeState('idle') };
  return unexpectedWrite();
};
export const resetEmailChangeWizard = unexpectedWrite;
export const savePendingNewEmailVerification = unexpectedWrite;
export const touchPendingNewEmailVerification = unexpectedWrite;
