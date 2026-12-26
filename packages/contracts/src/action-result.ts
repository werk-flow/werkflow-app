/**
 * The failure codes that the shared guards return, whatever the area: the
 * session and organization checks, the role check, the boundary parse, the
 * closed-period refusal (`timeWriteFailure` in lib/time-tracking/closed-periods.ts),
 * a read that could not complete (`load_failed`: a failed read is never "not
 * found" and never skips a pre-check), a responsibility read that could not
 * complete, and the last-resort catch. `lib/action-messages.ts` gives each one
 * German sentence, so a component never repeats them.
 */
export type SharedFailureCode =
  | 'not_authenticated'
  | 'no_active_org'
  | 'not_a_member'
  | 'not_authorized'
  | 'invalid_input'
  | 'recorded_time_too_old'
  | 'period_closed'
  | 'attempt_changed'
  | 'load_failed'
  | 'responsibility_load_failed'
  | 'unexpected_error';
