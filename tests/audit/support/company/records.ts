import { resolveBerlinWallTime } from '@werkflow/domain/berlin';
import { getHolidayName } from '../../../../lib/personnel/holidays';
import { shiftIsoDateByDays } from '../../../../lib/personnel/types';
import { createAdminClient } from '../../../golden/support/db/shared';
import type { TestWorld } from '../../../golden/support/world';

/** The ids of the company's records by area and key, such as `job:therme`. */
export class CompanyRecords {
  private readonly ids: Map<string, string>;

  constructor(saved: Readonly<Record<string, string>> = {}) {
    this.ids = new Map(Object.entries(saved));
  }

  add(area: string, key: string, id: string): string {
    this.ids.set(`${area}:${key}`, id);
    return id;
  }

  id(area: string, key: string): string {
    const id = this.ids.get(`${area}:${key}`);
    if (!id) throw new Error(`The company has no ${area} „${key}“.`);
    return id;
  }

  toJSON(): Record<string, string> {
    return Object.fromEntries(this.ids);
  }
}

/** The cleanup finds an organization of a test run by the first words of its name. */
export const COMPANY_NAME = 'Golden Test SHK Kirsch & Kirsch Wasser und Wärme';

/** What each area of the seed gets. */
export type CompanySeed = {
  admin: ReturnType<typeof createAdminClient>;
  world: TestWorld;
  organizationId: string;
  /** The owner, role `admin`. */
  ownerId: string;
  /** The office member, role `buero`. */
  officeId: string;
  /** The run's business date and the Monday of its week. */
  today: string;
  monday: string;
  records: CompanyRecords;
};

/** The ISO instant of a Berlin wall time. */
export function berlinInstant(dateIso: string, time: string): string {
  const resolved = resolveBerlinWallTime(`${dateIso}T${time}`);
  if (!resolved) throw new Error(`${dateIso} ${time} is no Berlin wall time.`);
  return resolved.instant.toISOString();
}

/** An instant of today, in minutes before now. A run soon after midnight shortens the day, so none falls on yesterday. */
export function minutesAgo(seed: Pick<CompanySeed, 'today'>, minutes: number): string {
  const now = Date.now();
  const share = Math.min(1, (now - Date.parse(berlinInstant(seed.today, '00:00'))) / (240 * 60_000));
  return new Date(now - minutes * share * 60_000).toISOString();
}

export function day(seed: Pick<CompanySeed, 'today'>, offset: number): string {
  return shiftIsoDateByDays(seed.today, offset);
}

/** The next workday after `offset` days, so a planned date never falls on a weekend or a holiday. */
export function workday(seed: Pick<CompanySeed, 'today'>, offset: number): string {
  let date = day(seed, offset);
  while ([0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay()) || getHolidayName('NW', date))
    date = shiftIsoDateByDays(date, 1);
  return date;
}
