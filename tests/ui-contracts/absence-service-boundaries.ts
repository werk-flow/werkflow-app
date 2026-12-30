// Isolated stand-in for the affected-visits read, the sickness lists and
// `@/lib/sickness/actions`. The spec sets what they answer before it acts.
import type { AbsenceAffectedVisits, AbsenceAffectedVisitsInput } from '@/lib/calendar/absence-visits-types';
import type {
  ChangeSicknessDaysResult,
  CreateSicknessReportResult,
  OwnSicknessOverviewResult,
} from '@/lib/sickness/actions';
import type { SicknessReport } from '@/lib/sickness/types';
import type { ClosedMonths } from '@/lib/time-accounts/closed-months-missing-absences';
import { answerReads } from './background-read-boundaries';
import { absenceAffectedVisitsInputSchema } from '@/lib/calendar/absence-visits-types';

export const ABSENT_RECORD_ID = '00000000-0000-4000-8000-000000000021';
export const PRESENT_RECORD_ID = '00000000-0000-4000-8000-000000000022';

declare global {
  interface Window {
    uiContractAbsence: {
      /** What the affected-visits read answers next; null fails it. */
      affected: AbsenceAffectedVisits | null;
      reads: AbsenceAffectedVisitsInput[];
      /** The person's own reports, as the next read of them answers; null fails it. */
      ownReports: SicknessReport[] | null;
      closed: boolean | null;
      refusal?: 'overlap_conflict' | 'start_too_far_future';
      /** The closed months the next save misses, and whether it overlaps approved vacation; null: unread. */
      closedMonths: ClosedMonths;
      vacationOverlap: boolean | null;
      /** Each accepted save, by its action. */
      saves: string[];
    };
  }
}

const savedReport: SicknessReport = {
  id: 'contract-sickness',
  organizationId: 'contract-organization',
  employeeRecordId: ABSENT_RECORD_ID,
  absenceType: 'krankheit',
  startDate: '2026-06-29',
  endDate: '2026-07-03',
  dayPortion: 'full',
  status: 'reported',
  evidenceRequired: false,
  evidenceStatus: 'not_required',
  reportedBy: 'contract-user',
  cancelledBy: null,
  cancelledAt: null,
  cancellationReason: null,
  createdAt: '2026-10-30T05:45:00.000Z',
  updatedAt: '2026-10-30T05:45:00.000Z',
};

window.uiContractAbsence = {
  affected: {
    through: '2026-11-12',
    visits: [
      {
        occurrenceId: 'contract-visit-1',
        date: '2026-10-30',
        time: '08:00',
        title: 'Heizungswartung Familie Berger',
        jobNumber: 'AUF-2026-145',
        dispatchState: 'ausstehend',
      },
      {
        occurrenceId: 'contract-visit-2',
        date: '2026-11-02',
        time: null,
        title: 'Badsanierung Projekt Lindenstraße',
        jobNumber: 'AUF-2026-150',
        dispatchState: 'nicht_gesendet',
      },
    ],
  },
  reads: [],
  ownReports: [savedReport],
  closed: null,
  closedMonths: [],
  vacationOverlap: false,
  saves: [],
};

/** The person's one saved report, as their own section and the office's list read it. */
export function readOwnSicknessContract(): OwnSicknessOverviewResult {
  const { ownReports } = window.uiContractAbsence;
  if (!ownReports) return { success: false, error: 'load_failed' };
  return {
    success: true,
    overview: {
      employeeRecordId: ABSENT_RECORD_ID,
      businessDate: '2026-10-30',
      reports: structuredClone(ownReports),
    },
  };
}

export function readRecordSicknessContract(): { success: true; reports: SicknessReport[] } {
  return { success: true, reports: [structuredClone(savedReport)] };
}

export async function readAffectedVisitsContract(
  input: AbsenceAffectedVisitsInput,
): Promise<({ success: true } & AbsenceAffectedVisits) | { success: false; error: string }> {
  const state = window.uiContractAbsence;
  state.reads.push(input);
  return state.affected
    ? { success: true, ...structuredClone(state.affected) }
    : { success: false, error: 'load_failed' };
}

function createdReport(
  action: string,
  days: Pick<SicknessReport, 'employeeRecordId' | 'startDate' | 'endDate'>,
): CreateSicknessReportResult {
  const { refusal, vacationOverlap, closedMonths, saves } = window.uiContractAbsence;
  if (refusal) return { success: false, error: refusal };
  saves.push(action);
  const { employeeRecordId, startDate, endDate } = days;
  return {
    success: true,
    vacationOverlap,
    closedMonths,
    report: { ...savedReport, employeeRecordId, startDate, endDate },
  };
}

/** The office's save: accepted at once, open-ended from the chosen start. */
export async function recordSicknessForMember(input: {
  employeeRecordId: string;
  startDate: string;
  endDate: string | null;
}): Promise<CreateSicknessReportResult> {
  return createdReport('recordSicknessForMember', input);
}

export async function reportOwnSickness(input: {
  startDate: string;
  endDate: string | null;
}): Promise<CreateSicknessReportResult> {
  return createdReport('reportOwnSickness', { ...input, employeeRecordId: ABSENT_RECORD_ID });
}

function changedReport(action: string, change: Partial<SicknessReport>): ChangeSicknessDaysResult {
  const { closedMonths, saves } = window.uiContractAbsence;
  saves.push(action);
  return { success: true, report: { ...savedReport, ...change }, closedMonths };
}

export async function endSicknessReport(input: { endDate: string }): Promise<ChangeSicknessDaysResult> {
  return changedReport('endSicknessReport', { endDate: input.endDate });
}

export async function correctSicknessReport(input: {
  startDate: string;
  endDate: string | null;
}): Promise<ChangeSicknessDaysResult> {
  return changedReport('correctSicknessReport', { startDate: input.startDate, endDate: input.endDate });
}

export async function cancelSicknessReport(): Promise<ChangeSicknessDaysResult> {
  return changedReport('cancelSicknessReport', { status: 'cancelled' });
}

export async function setSicknessEvidence(): Promise<never> {
  throw new Error('Unexpected evidence change in isolated UI contracts.');
}

answerReads({
  'absence-affected-visits': (input) =>
    readAffectedVisitsContract(absenceAffectedVisitsInputSchema.parse(input)),
  'own-sickness-reports': () => readOwnSicknessContract(),
  'sickness-reports-for-record': () => readRecordSicknessContract(),
});
