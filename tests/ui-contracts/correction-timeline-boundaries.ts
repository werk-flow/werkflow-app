// The planned-visit read of a forgotten day's timeline, held until the spec
// answers it, so a contract can act while the read for a new person runs.
import type { PlannedCorrectionVisit } from '@/lib/time-corrections/types';
import { answerReads } from './background-read-boundaries';

export type PlannedVisitsAnswer =
  | { success: true; visits: PlannedCorrectionVisit[] }
  | { success: false; error: string };

type PlannedVisitsState = {
  /** Every read the timeline issued, in order, with its input. */
  calls: unknown[];
  /** Resolvers in request order, including reads the timeline has since abandoned. */
  answers: Array<(answer: PlannedVisitsAnswer) => void>;
};

declare global {
  interface Window {
    uiContractPlannedVisits: PlannedVisitsState;
  }
}

window.uiContractPlannedVisits = { calls: [], answers: [] };

export function readPlannedVisitsContract(input: unknown): Promise<PlannedVisitsAnswer> {
  window.uiContractPlannedVisits.calls.push(input);
  return new Promise((resolve) => window.uiContractPlannedVisits.answers.push(resolve));
}

answerReads({
  'time-correction-planned-visits': (input) => readPlannedVisitsContract(input),
});
