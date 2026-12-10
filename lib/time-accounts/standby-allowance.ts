import {
  addLocalDays,
  formatBerlinLocalDate,
  getLocalWeekday,
  resolveBerlinWallTime,
} from '@werkflow/domain/berlin';

/**
 * The Bereitschaftspauschale (werk-flow/werkflow-planning#684): a flat amount
 * in cents per covered standby week or per standby shift, from a Berlin start
 * date on. A later start wins; on the same start the later recorded one. A
 * rule without an amount switches the Pauschale off.
 */
export type StandbyAllowanceUnit = 'week' | 'shift';

const STANDBY_ALLOWANCE_UNITS = ['week', 'shift'] as const satisfies readonly StandbyAllowanceUnit[];

/** 10.000 € in cents, the database's bound (standby_allowance_rules_amount_check). */
export const STANDBY_ALLOWANCE_MAX_CENTS = 1_000_000;

export type StandbyAllowanceRule = {
  id: string;
  effectiveFrom: string;
  /** Null switches the Pauschale off. */
  amountCents: number | null;
  unit: StandbyAllowanceUnit | null;
  recordedAt: string;
};

/** The rows of `standby_allowance_rules` the settings and the export read. */
export type StandbyAllowanceRuleRow = {
  id: string;
  effective_from: string;
  amount_cents: number | null;
  unit: string | null;
  recorded_at: string;
};

export function toStandbyAllowanceUnit(unit: string | null): StandbyAllowanceUnit | null {
  return STANDBY_ALLOWANCE_UNITS.find((known) => known === unit) ?? null;
}

/**
 * By start date, then by recording instant, compared as times. Rows read in
 * the database's order (start, recording, id) keep it on an exact tie.
 */
export function toStandbyAllowanceRules(rows: readonly StandbyAllowanceRuleRow[]): StandbyAllowanceRule[] {
  return rows
    .map((row) => {
      const unit = toStandbyAllowanceUnit(row.unit);
      return {
        id: row.id,
        effectiveFrom: row.effective_from,
        // An amount without a unit this build knows pays nothing rather than a guess.
        amountCents: unit ? row.amount_cents : null,
        unit,
        recordedAt: row.recorded_at,
      };
    })
    .sort((left, right) =>
      left.effectiveFrom === right.effectiveFrom
        ? Date.parse(left.recordedAt) - Date.parse(right.recordedAt)
        : left.effectiveFrom.localeCompare(right.effectiveFrom),
    );
}

/** The rule in force on a Berlin date; undefined before the first one. Takes sorted rules. */
export function standbyAllowanceOn(
  rules: readonly StandbyAllowanceRule[],
  localDate: string,
): StandbyAllowanceRule | undefined {
  return rules.findLast((rule) => rule.effectiveFrom <= localDate);
}

/**
 * Whether a Pauschale is in force on any date of a period: a rule with an
 * amount pays from the later of its start and the period's, unless a later
 * rule replaces it by then. Takes sorted rules.
 */
export function standbyAllowancePaysWithin(
  rules: readonly StandbyAllowanceRule[],
  periodStartDate: string,
  periodEndDate: string,
): boolean {
  return rules.some((rule) => {
    if (rule.amountCents === null || rule.effectiveFrom > periodEndDate) return false;
    const firstDay = rule.effectiveFrom > periodStartDate ? rule.effectiveFrom : periodStartDate;
    return standbyAllowanceOn(rules, firstDay) === rule;
  });
}

/** An on-call shift as its history recorded it at the period's close (read_on_call_coverage). */
export type OnCallCoverage = {
  shiftId: string;
  startsAt: string;
  endsAt: string;
  memberIds: readonly string[];
};

/** What one person earns under one rule in a period. */
export type StandbyAllowanceCount = {
  employeeRecordId: string;
  ruleId: string;
  unit: StandbyAllowanceUnit;
  count: number;
  amountPerUnitCents: number;
  amountCents: number;
};

const THURSDAY = 3;

/** The Thursdays of a period: each stands for its Monday-to-Sunday week. */
function periodThursdays(periodStartDate: string, periodEndDate: string): string[] {
  const thursdays: string[] = [];
  for (let date = periodStartDate; date <= periodEndDate; date = addLocalDays(date, 1)) {
    if (getLocalWeekday(date) === THURSDAY) thursdays.push(date);
  }
  return thursdays;
}

const FRACTION = /\.(\d+)/;

/**
 * An instant in epoch microseconds, the database's precision: a handover
 * stamped 0.5 ms after noon must not compare equal to noon.
 */
function epochMicros(instant: string): number {
  const fraction = FRACTION.exec(instant)?.[1] ?? '';
  const whole = Date.parse(instant.replace(FRACTION, ''));
  if (Number.isNaN(whole)) throw new Error('invalid_instant');
  return whole * 1000 + Number(fraction.padEnd(6, '0').slice(0, 6));
}

/** Thursday 12:00 Berlin time in epoch microseconds: the moment that decides who holds its week. */
function weekAnchor(thursday: string): number {
  const resolved = resolveBerlinWallTime(`${thursday}T12:00`);
  if (!resolved) throw new Error('invalid_berlin_time');
  return resolved.instant.getTime() * 1000;
}

const covers = (shift: OnCallCoverage, instant: number): boolean =>
  epochMicros(shift.startsAt) <= instant && instant < epochMicros(shift.endsAt);

/**
 * The Pauschale of a period per person and rule.
 *
 * - Per week: a Monday-to-Sunday week counts in the month of its Thursday, so
 *   a week across a month boundary counts once. It counts once for each person
 *   on call at that Thursday 12:00 Berlin time, also when they hold two shifts
 *   then, under the rule in force on that Thursday.
 * - Per shift: a shift counts in the month of its Berlin start date, once for
 *   each of its people, under the rule in force on that date.
 *
 * A shift covers its start up to its end. A rule that is off counts nothing.
 */
export function countStandbyAllowance(input: {
  rules: readonly StandbyAllowanceRule[];
  shifts: readonly OnCallCoverage[];
  periodStartDate: string;
  periodEndDate: string;
}): StandbyAllowanceCount[] {
  const { rules, shifts, periodStartDate, periodEndDate } = input;
  const counts = new Map<string, StandbyAllowanceCount>();
  const add = (
    employeeRecordId: string,
    rule: StandbyAllowanceRule | undefined,
    unit: StandbyAllowanceUnit,
  ) => {
    if (!rule || rule.unit !== unit || rule.amountCents === null) return;
    const key = `${rule.id}|${employeeRecordId}`;
    const current = counts.get(key);
    counts.set(key, {
      employeeRecordId,
      ruleId: rule.id,
      unit,
      count: (current?.count ?? 0) + 1,
      amountPerUnitCents: rule.amountCents,
      amountCents: (current?.amountCents ?? 0) + rule.amountCents,
    });
  };

  for (const thursday of periodThursdays(periodStartDate, periodEndDate)) {
    const anchor = weekAnchor(thursday);
    const holders = new Set(
      shifts.filter((shift) => covers(shift, anchor)).flatMap((shift) => shift.memberIds),
    );
    for (const employeeRecordId of holders)
      add(employeeRecordId, standbyAllowanceOn(rules, thursday), 'week');
  }

  for (const shift of shifts) {
    const startDate = formatBerlinLocalDate(shift.startsAt);
    if (startDate < periodStartDate || startDate > periodEndDate) continue;
    for (const employeeRecordId of new Set(shift.memberIds))
      add(employeeRecordId, standbyAllowanceOn(rules, startDate), 'shift');
  }

  return [...counts.values()].sort(
    (left, right) =>
      left.employeeRecordId.localeCompare(right.employeeRecordId) || left.ruleId.localeCompare(right.ruleId),
  );
}
