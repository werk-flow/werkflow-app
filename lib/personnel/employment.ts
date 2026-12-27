import type { Tables } from '@werkflow/database-types';

/**
 * The days a person is employed, as inclusive Berlin business dates, null when
 * open: the personnel record's entry and exit dates, and the employments a
 * return after an exit closed (`employee_earlier_employments`). The employment
 * lifecycle writes the exit date on an exit and a planned exit, so the record's
 * exit date is the lifecycle exit.
 */
export type EmploymentInterval = {
  entryDate: string | null;
  exitDate: string | null;
  /** Required, so no caller forgets the days before a return. */
  earlier: ReadonlyArray<{ firstDay: string | null; lastDay: string }>;
};

/** The columns of `employee_records` behind an `EmploymentInterval`. */
export const EMPLOYMENT_COLUMNS =
  'entry_date, exit_date, employee_earlier_employments(first_day, last_day)' as const;

export type EmploymentRow = Pick<Tables<'employee_records'>, 'entry_date' | 'exit_date'> & {
  employee_earlier_employments: ReadonlyArray<
    Pick<Tables<'employee_earlier_employments'>, 'first_day' | 'last_day'>
  >;
};

export function employmentOf(row: EmploymentRow): EmploymentInterval {
  return {
    entryDate: row.entry_date,
    exitDate: row.exit_date,
    earlier: row.employee_earlier_employments.map((earlier) => ({
      firstDay: earlier.first_day,
      lastDay: earlier.last_day,
    })),
  };
}

type EmploymentDates = Pick<EmploymentInterval, 'entryDate' | 'exitDate'>;

const coversDayBetween = ({ entryDate, exitDate }: EmploymentDates, from: string, to: string): boolean =>
  (entryDate === null || entryDate <= to) && (exitDate === null || exitDate >= from);

/** The employments a return closed that cover a day of `from` to `to`, oldest first. */
export function earlierEmploymentsBetween(
  employment: EmploymentInterval,
  from: string,
  to: string,
): EmploymentDates[] {
  return employment.earlier
    .toSorted((left, right) => left.lastDay.localeCompare(right.lastDay))
    .map(({ firstDay, lastDay }) => ({ entryDate: firstDay, exitDate: lastDay }))
    .filter((earlier) => coversDayBetween(earlier, from, to));
}

/** The employments that cover a day of `from` to `to`, oldest first; the current one comes last. */
function employmentsBetween(employment: EmploymentInterval, from: string, to: string): EmploymentDates[] {
  const earlier = earlierEmploymentsBetween(employment, from, to);
  return coversDayBetween(employment, from, to) ? [...earlier, employment] : earlier;
}

/** Whether the person was employed on at least one day of `from` to `to`. */
export function isEmployedBetween(employment: EmploymentInterval, from: string, to: string): boolean {
  return employmentsBetween(employment, from, to).length > 0;
}

/**
 * The entry and exit date to show for the days `from` to `to`: the record's own
 * when it is employed on one of them, else those of the latest earlier
 * employment in them, else the record's own. Two employments in the same days
 * never read as one, because the person was away between them. So the days
 * before that exit then read as before the entry.
 */
export function employmentDatesBetween(
  employment: EmploymentInterval,
  from: string,
  to: string,
): EmploymentDates {
  const { entryDate, exitDate } = employmentsBetween(employment, from, to).at(-1) ?? employment;
  return { entryDate, exitDate };
}
