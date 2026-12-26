'use server';

import { z } from '@/lib/zod';
import type { ActionResult } from '@/lib/action-result';
import { parseIsoDateRange } from '@/lib/calendar/date-range';
import { getUserWithMemberships } from '@/lib/data/cached';
import { logReadFailure } from '@/lib/data/read-request-cache';
import { loadOccurrenceDispatchStates } from '@/lib/dispatch/server';
import { authenticateAndAuthorize } from '@/lib/jobs/auth';
import { addLocalDays } from '@werkflow/domain/berlin';
import { readVisitsInPeriod } from '@/lib/planning/period-visits';
import { loadDailyTargetsByRecord, type DailyTargetsByRecord } from '@/lib/planning/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { OrgRole } from '@/lib/roles';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import {
  EMPTY_CALENDAR_BOARD,
  type CalendarBoardContext,
  type CalendarBoardDay,
  type CalendarBoardRow,
} from './board';
import { accessEndDatesByRecord } from '@/lib/planning/availability';
import {
  boardDisplayName,
  boardLoadFailed,
  loadBoardRecords,
  loadRowlessAssignees,
  loadTeamByRecord,
  loadTeamMemberships,
  type BoardRecord,
  type BoardTeam,
} from './board-reads';

/**
 * The board context reader (P1-24a): rows, daily targets, dispatch states and
 * material demand for one date window, beside the calendar window GET. The
 * client reaches it through GET /api/calendar-board. Managers see every
 * active employee record; an employee sees exactly their own record and their
 * own targets, and never another person's capacity, absence or dispatch.
 */
export type CalendarBoardInput = {
  organizationId: string;
  fromDate: string;
  toDate: string;
};

export type CalendarBoardResult = ActionResult<CalendarBoardContext>;

const occurrenceRowSchema = z.array(
  z.object({
    id: z.string(),
    job_id: z.string().nullable(),
    // A manager's read names every assignee; an employee's names nobody.
    assignments: z.array(z.object({ employee_record_id: z.string() })).optional(),
  }),
);

function isoDatesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let date = from; date <= to; date = addLocalDays(date, 1)) dates.push(date);
  return dates;
}

const calendarBoardInputSchema = z.object({
  organizationId: uuidSchema,
  fromDate: z.string().max(10),
  toDate: z.string().max(10),
});

export async function getCalendarBoardContext(rawInput: CalendarBoardInput): Promise<CalendarBoardResult> {
  // The memberships come with the identity check, so the authorization below waits for no second read.
  const caller = await getUserWithMemberships();
  if (!caller) return { success: false, error: 'not_authenticated' };
  const parsed = calendarBoardInputSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  const dates = parseIsoDateRange({ from: input.fromDate, to: input.toDate });
  if (!dates) return { success: false, error: 'invalid_input' };
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  if (auth.context.orgId !== input.organizationId) return { success: false, error: 'organization_changed' };
  const { orgId, userId, isManagerOrAbove } = auth.context;
  const admin = createSupabaseAdminClient();

  // A manager's visits name everyone and wait for no record; an employee's need their own record first.
  const [recordsResult, managerOccurrences] = await Promise.all([
    loadBoardRecords({ admin, orgId, userId, isManagerOrAbove, dates }),
    isManagerOrAbove ? loadWindowOccurrences({ admin, orgId, dates, ownRecordId: null }) : undefined,
  ]);
  if (recordsResult.error) return boardLoadFailed('employee records', recordsResult.error.code);
  const records = recordsResult.data;
  const recordIds = records.map((record) => record.id);
  const userIds = records.flatMap((record) => (record.user_id ? [record.user_id] : []));
  const ownRecordId = isManagerOrAbove ? null : (recordIds[0] ?? null);
  if (!isManagerOrAbove && !ownRecordId) {
    return { success: true, ...EMPTY_CALENDAR_BOARD };
  }

  // Capacity/person labels, teams and occurrence badges are independent once the
  // authorized employee scope is known. No branch waits for another.
  const [profilesResult, membersResult, teamByRecord, targets, occurrenceContext] = await Promise.all([
    userIds.length
      ? readInBatches(userIds, (ids) =>
          admin
            .from('profiles')
            .select('id, first_name, last_name')
            .in('id', [...ids]),
        )
      : { data: [], error: null },
    userIds.length
      ? readInBatches(userIds, (ids) =>
          admin
            .from('organization_members')
            .select('user_id, role')
            .eq('organization_id', orgId)
            .in('user_id', [...ids]),
        )
      : { data: [], error: null },
    loadBoardTeams(admin, orgId, recordIds, dates.from),
    loadDailyTargetsByRecord({
      admin,
      orgId,
      employees: records,
      dates: isoDatesBetween(dates.from, dates.to),
    }),
    loadCalendarBoardOccurrenceContext({
      admin,
      orgId,
      ownRecordId,
      rowRecordIds: new Set(recordIds),
      windowOccurrences:
        managerOccurrences === undefined
          ? loadWindowOccurrences({ admin, orgId, dates, ownRecordId })
          : managerOccurrences,
    }),
  ]);
  if (profilesResult.error) return boardLoadFailed('profiles', profilesResult.error.code);
  if (membersResult.error) return boardLoadFailed('members', membersResult.error.code);
  if (!teamByRecord.success) return teamByRecord;
  if (!targets) return boardLoadFailed('daily targets', null);
  if (!occurrenceContext) return boardLoadFailed('occurrence context', null);
  const profiles = new Map((profilesResult.data ?? []).map((profile) => [profile.id, profile]));
  const roles = new Map((membersResult.data ?? []).map((member) => [member.user_id, member.role]));
  const rows = toBoardRows({ records, profiles, roles, teamByRecord: teamByRecord.teams });
  return {
    success: true,
    rows,
    days: toBoardDays(targets),
    ...occurrenceContext,
  };
}

function toBoardRows(input: {
  records: BoardRecord[];
  profiles: Map<string, { first_name: string | null; last_name: string | null }>;
  roles: Map<string, OrgRole>;
  teamByRecord: Map<string, BoardTeam>;
}): CalendarBoardRow[] {
  const { profiles, roles, teamByRecord } = input;
  const accessEndByRecord = accessEndDatesByRecord(input.records);
  return input.records.map((record) => {
    const profile = record.user_id ? profiles.get(record.user_id) : undefined;
    const role = record.user_id ? (roles.get(record.user_id) ?? null) : null;
    const team = teamByRecord.get(record.id) ?? null;
    return {
      employeeRecordId: record.id,
      userId: record.user_id,
      displayName: boardDisplayName(record, profile),
      role,
      hasLogin: role !== null,
      teamId: team?.id ?? null,
      teamName: team?.name ?? null,
      entryDate: record.entry_date,
      exitDate: record.exit_date,
      accessEndDate: accessEndByRecord.get(record.id) ?? null,
    };
  });
}

function toBoardDays(targets: DailyTargetsByRecord): CalendarBoardDay[] {
  const pendingByRecordDate = new Set(
    targets.pendingVacation.flatMap((request) =>
      isoDatesBetween(request.start_date, request.end_date).map(
        (date) => `${request.employee_record_id}:${date}`,
      ),
    ),
  );
  const days: CalendarBoardDay[] = [];
  for (const [key, target] of targets.targetByEmployeeDate) {
    const separator = key.indexOf(':');
    const employeeRecordId = key.slice(0, separator);
    days.push({
      employeeRecordId,
      date: target.date,
      targetMinutes: target.targetMinutes,
      baseTargetMinutes: target.baseTargetMinutes,
      reason: target.isClosureDay
        ? 'closure'
        : target.isHoliday
          ? 'holiday'
          : target.baseTargetMinutes === 0
            ? 'no_work_day'
            : 'working',
      label: target.closureLabel ?? target.holidayName,
      absence: target.absence ? { type: target.absence.type, portion: target.absence.portion } : null,
      pendingVacation: pendingByRecordDate.has(key),
    });
  }
  return days;
}

type OccurrenceRow = z.infer<typeof occurrenceRowSchema>[number];

/**
 * The window's scheduled occurrences, the same as the window reader's. An
 * employee's read holds their own visits and names nobody; a manager's read
 * names every assignee. Null after a logged failure.
 */
async function loadWindowOccurrences({
  admin,
  orgId,
  dates,
  ownRecordId,
}: {
  admin: ReturnType<typeof createSupabaseAdminClient>;
  orgId: string;
  dates: { from: string; to: string };
  ownRecordId: string | null;
}): Promise<OccurrenceRow[] | null> {
  // The select is a string, so the rows are validated after the read.
  const occurrenceSelect: string = ownRecordId
    ? 'id, job_id'
    : 'id, job_id, assignments:planning_occurrence_assignments!planning_occurrence_assignments_occurrence_id_fkey(employee_record_id)';
  const occurrences = await readVisitsInPeriod<unknown, { message: string; code?: string }>(
    admin,
    { orgId, periods: [dates], people: ownRecordId ? [ownRecordId] : 'everyone' },
    (visits, from, to) =>
      visits.select(occurrenceSelect).eq('status', 'scheduled').order('id').range(from, to),
  );
  if (occurrences.error) {
    logReadFailure('Calendar board read failed: window occurrences', {
      code: occurrences.error.code ?? 'unknown',
      message: occurrences.error.message,
    });
    return null;
  }
  const parsedRows = occurrenceRowSchema.safeParse(occurrences.data);
  if (!parsedRows.success) {
    logReadFailure('Calendar board read failed: window occurrences', { code: 'unexpected_shape' });
    return null;
  }
  return parsedRows.data;
}

/** The team of each record on the window's first day. */
async function loadBoardTeams(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  orgId: string,
  recordIds: readonly string[],
  windowStart: string,
): ReturnType<typeof loadTeamByRecord> {
  const memberships = await loadTeamMemberships(admin, orgId, recordIds, windowStart);
  if (memberships.error) return boardLoadFailed('team memberships', memberships.error.code);
  return loadTeamByRecord(admin, orgId, memberships.data);
}

/** Caller supplies only the organization and employee scope it authorized. */
async function loadCalendarBoardOccurrenceContext(input: {
  admin: ReturnType<typeof createSupabaseAdminClient>;
  orgId: string;
  ownRecordId: string | null;
  /** The records that have a row; the visits may name others. */
  rowRecordIds: ReadonlySet<string>;
  /** Null after a logged failure. */
  windowOccurrences: OccurrenceRow[] | null | Promise<OccurrenceRow[] | null>;
}): Promise<Pick<CalendarBoardContext, 'dispatch' | 'materialDemandJobIds' | 'rowlessAssignees'> | null> {
  const { admin, orgId, ownRecordId } = input;
  const occurrenceRows = await input.windowOccurrences;
  if (!occurrenceRows) return null;
  const jobIds = [...new Set(occurrenceRows.flatMap((row) => (row.job_id ? [row.job_id] : [])))];

  const [dispatch, materialResult, rowless] = await Promise.all([
    loadOccurrenceDispatchStates(
      admin,
      orgId,
      occurrenceRows.map((row) => row.id),
    ),
    jobIds.length
      ? readInBatches(jobIds, (ids) =>
          // A job holds many lines, so one answer can end before the batch's last job.
          readCompleteRows(
            (from, to) =>
              admin
                .from('job_material_lines')
                .select('job_id')
                .eq('organization_id', orgId)
                .in('job_id', [...ids])
                .gt('planned_quantity', 0)
                .order('id')
                .range(from, to),
            LIST_ROW_CAP,
          ),
        )
      : { data: [], error: null },
    // An employee's board names nobody else, so only a manager's read collects the assignees.
    loadRowlessAssignees(
      admin,
      orgId,
      ownRecordId ? [] : assignedRecordIdsOf(occurrenceRows).filter((id) => !input.rowRecordIds.has(id)),
    ),
  ]);
  if (materialResult.error) {
    logReadFailure('Calendar board read failed: material demand', {
      code: materialResult.error.code ?? 'unknown',
    });
  }
  if (!dispatch || materialResult.error || !rowless.success) return null;

  return {
    dispatch: ownRecordId ? dispatch.filter((entry) => entry.employeeRecordId === ownRecordId) : dispatch,
    materialDemandJobIds: [
      ...new Set((materialResult.data ?? []).flatMap((line) => (line.job_id ? [line.job_id] : []))),
    ],
    rowlessAssignees: rowless.assignees,
  };
}

/** Every person the occurrences name, once. */
function assignedRecordIdsOf(rows: readonly OccurrenceRow[]): string[] {
  return [
    ...new Set(rows.flatMap((row) => (row.assignments ?? []).map((entry) => entry.employee_record_id))),
  ];
}
