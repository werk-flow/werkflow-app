import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { filterByQuery } from '@werkflow/domain/search-text';
import type { Article } from '@/material/articles';
import type { StoredBooking } from '@/material/booking-store';
import type { Action, BookedArticle, MaterialLine } from '@/material/lines';
import { jobNumberLabel } from '@/visit-messages';

/** An article to take: on the job's line if it has one, with its stock where the phone knows it. */
export type ArticlePick = { article: BookedArticle; known: Article | null; line: MaterialLine | null };

const bookedOf = ({ id, name, unit }: Article): BookedArticle => ({ itemId: id, name, unit });

/** What is searched in an article. */
const textOf = ({ article, known }: ArticlePick): string =>
  [
    article.name,
    known?.internalSku,
    known?.categoryName,
    known?.manufacturer,
    known?.primaryBarcode,
    ...(known?.stockByLocation.map(({ locationName }) => locationName) ?? []),
  ].join('\n');

/** The job's own material first, then the recent articles, then what the catalog found, each article once. */
export function picksOf(
  lines: readonly MaterialLine[],
  recent: readonly Article[],
  found: readonly Article[],
  query: string,
): ArticlePick[] {
  const known = new Map([...recent, ...found].map((article) => [article.id, article]));
  const picks = new Map<string, ArticlePick>();
  for (const line of lines)
    if (line.stands && !picks.has(line.itemId))
      picks.set(line.itemId, { article: line, known: known.get(line.itemId) ?? null, line });
  const add = (article: Article): void => {
    if (!picks.has(article.id))
      picks.set(article.id, { article: bookedOf(article), known: article, line: null });
  };
  recent.forEach(add);
  const here = filterByQuery([...picks.values()], query, textOf);
  // The server decides what matches in the catalog.
  const shown = new Set(here.map(({ article }) => article.itemId));
  return [
    ...here,
    ...found
      .filter(({ id }) => !shown.has(id))
      .map((article) => picks.get(article.id) ?? { article: bookedOf(article), known: article, line: null }),
  ];
}

/** What a form books. */
export type BookingTarget = ArticlePick & {
  action: Action;
  jobId: string;
  jobLabel: string;
  /** The line to book on; null when the take makes a new one. */
  lineId: string | null;
  /** The refused booking that is made anew. */
  replaces: StoredBooking | null;
};

/** What the way to the form names. A link may name anything. */
export type BookingParams = { jobId: string; action?: string; lineId?: string; replaces?: string };
const ACTION_NAMES: readonly Action[] = ['take', 'use', 'return'];

/**
 * What the form books: a step of a line, or a refused booking anew. A take whose line the job no longer
 * has with this article goes onto a new line. Null when the job has nothing of the kind.
 */
export function targetOf(
  { jobId, action: named, lineId, replaces }: BookingParams,
  pack: Pick<FieldWorkPack, 'job' | 'materialLines'> | null,
  lines: readonly MaterialLine[],
): BookingTarget | null {
  const action = ACTION_NAMES.find((name) => name === named);
  const jobLabel = jobNumberLabel(pack?.job.jobNumber ?? null);
  if (replaces !== undefined) {
    const old = lines
      .flatMap(({ bookings }) => bookings)
      .find(({ operationId, state }) => operationId === replaces && state === 'refused');
    if (!old) return null;
    const line = lines.find(({ id, itemId, stands }) => stands && id === old.lineId && itemId === old.itemId);
    const lineGone = pack !== null && !pack.materialLines.overflow && !line;
    return {
      jobId,
      jobLabel: old.jobLabel,
      action: old.action,
      article: old,
      known: null,
      line: line ?? null,
      lineId: old.action === 'take' && (old.newLine || lineGone) ? null : old.lineId,
      replaces: old,
    };
  }
  const line = lines.find(({ id, stands }) => stands && id === lineId);
  return action && line
    ? { jobId, jobLabel, action, article: line, known: null, line, lineId: line.id, replaces: null }
    : null;
}
