import type { Database } from '@werkflow/database-types';

// The five stages of a customer's case in the automation „Fotos vor der Fahrt“. The database stores when
// each one was reached, never the stage: this module alone says which time means which stage. While the office
// asks for something further, `photo_case_progress` gives the times of that request.

type ProgressColumn = keyof Database['public']['Views']['photo_case_progress']['Row'];

export const PHOTO_CASE_STAGES = ['gesendet', 'geoeffnet', 'fotos', 'geprueft', 'bereit'] as const;
export type PhotoCaseStage = (typeof PHOTO_CASE_STAGES)[number];

const REACHED_AT = {
  gesendet: 'started_at',
  geoeffnet: 'link_opened_at',
  fotos: 'photos_at',
  geprueft: 'checked_at',
  bereit: 'received_at',
} as const satisfies Record<PhotoCaseStage, ProgressColumn>;
type StageColumn = (typeof REACHED_AT)[PhotoCaseStage];
type StageTimes = Readonly<Record<StageColumn, string | null>>;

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
export const stageOf = (times: StageTimes): PhotoCaseStage =>
  PHOTO_CASE_STAGES.findLast((stage) => times[REACHED_AT[stage]] !== null) ?? 'gesendet';

/** The date a row shows for its stage: when the case reached it, or when its latest link was given. */
export const stageDate = (
  stage: PhotoCaseStage,
  times: StageTimes & { readonly link_issued_at: string },
): string => (stage === 'gesendet' ? null : times[REACHED_AT[stage]]) ?? times.link_issued_at;

/** A due row keeps its button after expiry. Only the wording changes. */
export function furtherLinkAction({
  reminderDue,
  linkExpired,
}: {
  reminderDue: boolean;
  linkExpired: boolean;
}): { label: string; remind: boolean } {
  const remind = reminderDue && !linkExpired;
  return { label: remind ? 'Erinnern' : 'Neuer Link', remind };
}

const REMINDER_AFTER_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * Whether the office should remind the customer: no photo arrived within two days of the latest link, and nobody has
 * made work of the Anfrage or closed it since.
 */
export function isReminderDue(
  progress: Pick<StageTimes, 'photos_at' | 'received_at'> & {
    readonly link_issued_at: string;
    readonly request_open: boolean | null;
  },
  now: Date,
): boolean {
  return (
    progress.photos_at === null &&
    progress.received_at === null &&
    progress.request_open !== false &&
    now.getTime() - Date.parse(progress.link_issued_at) >= REMINDER_AFTER_MS
  );
}
