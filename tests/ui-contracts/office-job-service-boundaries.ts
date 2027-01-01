// The office job page's Server Actions that its contracts never submit, and its read of the recorded time.
import { answerReads } from './background-read-boundaries';
import { holdWrite, unexpectedWrite } from './held-write-boundary';

export const nameWorkLead = unexpectedWrite;
export const endWorkLead = unexpectedWrite;
export const setJobCapabilityRequirements = unexpectedWrite;
export const createExtraOffer = unexpectedWrite;
export const decideOrderExtra = (input: unknown) => holdWrite('decideOrderExtra', input);
export const agreeOrderExtraTimeAndMaterial = unexpectedWrite;
export const applyWorkTemplate = unexpectedWrite;

answerReads({
  'time-entries-for-job': () => ({ success: true, entries: [], participants: [] }),
});
