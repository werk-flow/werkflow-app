// The office job page's Server Actions that its contracts never submit.
import { unexpectedWrite } from './held-write-boundary';

export const nameWorkLead = unexpectedWrite;
export const endWorkLead = unexpectedWrite;
export const setJobCapabilityRequirements = unexpectedWrite;
export const createExtraOffer = unexpectedWrite;
export const decideOrderExtra = unexpectedWrite;
export const agreeOrderExtraTimeAndMaterial = unexpectedWrite;
export const applyWorkTemplate = unexpectedWrite;
