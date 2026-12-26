import type { Database } from '@werkflow/database-types';

// The five stages of a customer's case in the automation „Fotos vor der Fahrt“. The database stores when
// each one was reached, never the stage: this module alone says which time means which stage.

type CaseRow = Database['public']['Tables']['photo_cases']['Row'];

export const PHOTO_CASE_STAGES = ['gesendet', 'geoeffnet', 'fotos', 'geprueft', 'bereit'] as const;
export type PhotoCaseStage = (typeof PHOTO_CASE_STAGES)[number];

const REACHED_AT = {
  gesendet: 'created_at',
  geoeffnet: 'link_opened_at',
  fotos: 'photos_at',
  geprueft: 'checked_at',
  bereit: 'received_at',
} as const satisfies Record<PhotoCaseStage, keyof CaseRow>;
type StageColumn = (typeof REACHED_AT)[PhotoCaseStage];

export const PHOTO_CASE_STAGE_LABELS: Readonly<Record<PhotoCaseStage, string>> = {
  gesendet: 'Link gesendet',
  geoeffnet: 'Geöffnet',
  fotos: 'Fotos da',
  geprueft: 'KI hat geprüft',
  bereit: 'Bereit',
};

/** What stands before the date of each stage on a customer's row. */
export const PHOTO_CASE_STAGE_DATE_WORDS: Readonly<Record<PhotoCaseStage, string>> = {
  gesendet: 'Link vom',
  geoeffnet: 'Geöffnet am',
  fotos: 'Fotos vom',
  geprueft: 'Geprüft am',
  bereit: 'Bereit seit',
};

/**
 * The stored times that place a case in `stage`: its own is set, and every later one is empty. So a case stands at
 * the furthest stage it reached: a skipped one, such as a check that failed, holds nobody back.
 */
export function stageColumns(stage: PhotoCaseStage): { reached: StageColumn; open: readonly StageColumn[] } {
  const later = PHOTO_CASE_STAGES.slice(PHOTO_CASE_STAGES.indexOf(stage) + 1);
  return { reached: REACHED_AT[stage], open: later.map((next) => REACHED_AT[next]) };
}

/** The furthest stage a case reached. */
export const stageOf = (times: Pick<CaseRow, StageColumn>): PhotoCaseStage =>
  PHOTO_CASE_STAGES.findLast((stage) => times[REACHED_AT[stage]] !== null) ?? 'gesendet';

/** The date a row shows for its stage: when the case reached it, or when its latest link was given. */
export const stageDate = (
  stage: PhotoCaseStage,
  times: Pick<CaseRow, StageColumn | 'link_issued_at'>,
): string => (stage === 'gesendet' ? null : times[REACHED_AT[stage]]) ?? times.link_issued_at;

const REMINDER_AFTER_MS = 2 * 24 * 60 * 60 * 1000;

/** Whether the office should remind the customer: no photo arrived within two days of the latest link. */
export function isReminderDue(
  times: Pick<CaseRow, 'photos_at' | 'received_at' | 'link_issued_at'>,
  now: Date,
): boolean {
  return (
    times.photos_at === null &&
    times.received_at === null &&
    now.getTime() - Date.parse(times.link_issued_at) >= REMINDER_AFTER_MS
  );
}
