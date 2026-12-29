import { parseListPage } from '@/lib/ui/list-pagination';
import { z } from '@/lib/zod';
import { PHOTO_CASE_STAGES, type PhotoCaseStage } from './stages';

export type PhotoCaseListQuery = { stage: PhotoCaseStage; page: number };

export type PhotoCaseListEntry = {
  id: string;
  customerName: string;
  customerPhone: string | null;
  /** When the customer reached the asked stage; for a sent link the latest one, so a reminded customer looks reminded. */
  stageDate: string;
  /** Something is still to be sent: the office can give a further link. */
  awaitsCustomer: boolean;
  /** No photo came within two days of the latest link, when the page was read. */
  reminderDue: boolean;
  /** Every link for what is still to be sent ran out, so the customer can open none. */
  linkExpired: boolean;
  /** How many photos arrived that the customer has not sent yet; the photos themselves stay hidden until then. */
  unsentPhotos: number;
  /** No Anfrage came of it, so the office can delete it. */
  deletable: boolean;
};

/** The page of one case. */
export const photoCaseHref = (caseId: string): string => `/automationen/${encodeURIComponent(caseId)}`;

export type PhotoCasePage = {
  /** How many customers are in each stage. */
  counts: Readonly<Record<PhotoCaseStage, number>>;
  /** The page's customers in the asked stage, the last to reach it first. */
  entries: PhotoCaseListEntry[];
};

/** URL state of `/automationen`; an unknown value falls back to the first page of the first stage. */
export function parsePhotoCaseListQuery(
  params: Record<string, string | string[] | undefined>,
): PhotoCaseListQuery {
  const page = params.page;
  return {
    stage: z.enum(PHOTO_CASE_STAGES).catch('gesendet').parse(params.schritt),
    page: parseListPage(typeof page === 'string' ? page : undefined),
  };
}
