// The web's state family of each state an Einsatz shows (components/auftraege/status-classes.ts), which
// decides its pill. lib/conventions/phone-visit-words.test.ts compares both sides. `quiet` is a state this
// app version does not know.

type Families = Readonly<Record<string, 'open' | 'working' | 'waiting' | 'done' | 'problem'>>;

/** @internal The comparison with the web reads both lists. */
export const EXECUTION_FAMILIES = {
  not_started: 'open',
  in_progress: 'working',
  interrupted: 'waiting',
  execution_complete: 'waiting',
  handed_over: 'done',
  cancelled: 'problem',
} as const satisfies Families;
/** @internal */
export const EVIDENCE_FAMILIES = {
  draft: 'open',
  submitted: 'waiting',
  approved: 'done',
  rejected: 'problem',
  correction_requested: 'waiting',
  voided: 'problem',
} as const satisfies Families;

const familyOf = (families: Families, state: string) =>
  Object.hasOwn(families, state) ? (families[state] ?? 'quiet') : 'quiet';
export const executionFamily = (state: string) => familyOf(EXECUTION_FAMILIES, state);
export const evidenceFamily = (status: string) => familyOf(EVIDENCE_FAMILIES, status);

/** @internal The states in which the web's work pack still takes time, new Arbeitsnachweise and the end of a visit. */
export const WORK_STATES: readonly string[] = ['not_started', 'in_progress', 'interrupted'];
/** Whether the Einsatz offers the clock, a new Arbeitsnachweis and „Einsatz abschließen“. A state this app version does not know offers none. */
export const takesWork = (state: string): boolean => WORK_STATES.includes(state);
