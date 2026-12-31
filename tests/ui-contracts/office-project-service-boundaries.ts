// The office project page's Server Actions that its contracts never submit.
import { unexpectedWrite } from './held-write-boundary';

export const updateJob = unexpectedWrite;
export const updateProject = unexpectedWrite;
export const deleteProject = unexpectedWrite;
export const setProjectCapabilityRequirements = unexpectedWrite;
