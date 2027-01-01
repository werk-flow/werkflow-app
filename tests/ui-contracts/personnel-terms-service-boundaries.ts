// The record's Wochenplan and Konditionen save at the write gate: the spec accepts a correction or
// refuses it with a code.
import type { UpdatePersonnelResult } from '@/lib/personnel/actions';
import { holdWrite } from './held-write-boundary';

type PersonnelActions = typeof import('@/lib/personnel/actions');

const correct = async (kind: string, input: unknown): Promise<UpdatePersonnelResult> => {
  const refusal = await holdWrite(kind, input);
  return refusal === null ? { success: true } : { success: false, error: refusal };
};

export const updatePersonnelMasterData = (
  ...args: Parameters<PersonnelActions['updatePersonnelMasterData']>
): Promise<UpdatePersonnelResult> => correct('updatePersonnelMasterData', args);

export const updateWorkSchedule = (
  id: string,
  { validFrom, dayMinutes, note }: Parameters<PersonnelActions['updateWorkSchedule']>[1],
  input: Parameters<PersonnelActions['updateWorkSchedule']>[2],
): Promise<UpdatePersonnelResult> =>
  correct('updateWorkSchedule', { id, shown: { validFrom, dayMinutes, note }, input });

export const updateEmploymentCondition = (
  id: string,
  shown: Parameters<PersonnelActions['updateEmploymentCondition']>[1],
  input: Parameters<PersonnelActions['updateEmploymentCondition']>[2],
): Promise<UpdatePersonnelResult> => {
  const { validFrom, employmentType, weeklyHours, vacationDaysPerYear, note } = shown;
  return correct('updateEmploymentCondition', {
    id,
    shown: { validFrom, employmentType, weeklyHours, vacationDaysPerYear, note },
    input,
  });
};

export {
  unexpectedWrite as addEmploymentCondition,
  unexpectedWrite as addWorkSchedule,
  unexpectedWrite as deleteEmploymentCondition,
  unexpectedWrite as deleteWorkSchedule,
} from './held-write-boundary';
