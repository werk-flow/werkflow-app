import { z } from '@/lib/zod';
import { boundedText } from '@/lib/validation/text';
import { uuidSchema } from '@/lib/validation/uuid';
import { TIMEOUTS_TO_STOP } from './omd/part-stop';
import type { OmdFailureCode } from './omd/product';

// The boundary of the OMD price fetch (werk-flow/werkflow-planning#770): the
// action inputs and the sentence each refused article carries. The server
// stages a fetched article as one line of a draft wholesaler batch; the
// existing preview and confirm of lib/inventory/wholesaler-import-actions.ts
// decide and write it.

/** The articles one part of the bulk refresh asks for. */
export const OMD_REFRESH_PART_ARTICLES = 25;

export const omdArticleInputSchema = z.object({ itemId: uuidSchema });
export type OmdArticleInput = z.infer<typeof omdArticleInputSchema>;

export const omdRefreshInputSchema = z.object({ supplierId: uuidSchema });
export type OmdRefreshInput = z.infer<typeof omdRefreshInputSchema>;

export const omdRefreshPartInputSchema = z.object({
  importId: uuidSchema,
  /** The last article number of the previous part; null for the first part. */
  after: boundedText(200).nullable(),
  /** The timeouts in a row the previous part ended with; 0 for the first part. */
  timeouts: z
    .number()
    .int()
    .min(0)
    .max(TIMEOUTS_TO_STOP - 1),
});
export type OmdRefreshPartInput = z.infer<typeof omdRefreshPartInputSchema>;

/** Why a refresh stopped before its last article; the articles after it stay unchanged. */
const OMD_STOPS = ['access_denied', 'throttled', 'timeout'] as const;
export type OmdStop = (typeof OMD_STOPS)[number];

/** The article numbers a part asked for, by what came back. */
export type OmdPartOutcome = {
  /** Own articles whose wholesaler number this part asked for, for the progress. */
  read: number;
  /** Article numbers whose answer was staged. */
  staged: number;
  /** Staged article numbers whose answer names a metal surcharge. */
  surcharged: string[];
  /** Refused article numbers with their sentence. */
  refused: { articleNumber: string; reason: string }[];
  /** The last article number of this part, for the next; null after the last part. */
  next: string | null;
  stopped: OmdStop | null;
  /** The timeouts in a row this part ended with, for the next part. */
  timeouts: number;
};

/** The next part of a basket lookup: after the last article number the previous part asked for, or from the start. */
export const omdBasketLookupInputSchema = z.object({ after: boundedText(200).nullable() });

/** A basket lookup's answers (werk-flow/werkflow-planning#961), as its route sends them. */
export const omdBasketLookupSchema = z.object({
  /** The draft batch with the found articles; null when the wholesaler found none. */
  importId: uuidSchema.nullable(),
  /** What „In den Katalog übernehmen“ writes as the supplier's catalog rows. */
  found: z.array(
    z.object({
      articleNumber: z.string(),
      name: z.string(),
      unit: z.string(),
      priceKind: z.enum(['net', 'list']),
      priceQuantity: z.number().int(),
      priceCents: z.number().int(),
    }),
  ),
  surcharged: z.array(z.string()),
  refused: z.array(z.object({ articleNumber: z.string(), reason: z.string() })),
  stopped: z.enum(OMD_STOPS).nullable(),
  /** Where the next part starts, and how many article numbers it has left; null after the last part. */
  next: z.object({ after: z.string(), remaining: z.number().int() }).nullable(),
});
export type OmdBasketLookup = z.infer<typeof omdBasketLookupSchema>;

const UNREADABLE = 'Die Antwort des Großhandels ist nicht lesbar.';
const NOT_SET_UP = 'Dieser Großhandel ist für Preisabfragen nicht eingerichtet.';

/** The sentence of each refused article, in the batch's report and in the dialog. */
export const OMD_FAILURE_REASONS: Readonly<Record<OmdFailureCode, string>> = {
  connection_unavailable: NOT_SET_UP,
  unsafe_endpoint: NOT_SET_UP,
  unsupported_version: NOT_SET_UP,
  invalid_input: 'Die Artikelnummer oder der Zugang ist unvollständig.',
  timeout: 'Der Großhandel antwortet nicht. Die Preise bleiben unverändert.',
  network_error: 'Der Großhandel ist gerade nicht erreichbar. Die Preise bleiben unverändert.',
  access_denied: 'Der Großhandel lehnt den Zugang ab. Prüfe die Zugangsdaten.',
  throttled: 'Der Großhandel bremst gerade. Versuch es später noch einmal.',
  not_found: 'Den Artikel gibt es beim Großhandel nicht.',
  alternative_product: 'Der Großhandel nennt einen anderen Artikel. Prüfe die Artikelnummer.',
  successor_product: 'Der Großhandel nennt einen Nachfolger. Prüfe die Artikelnummer.',
  ambiguous_product: 'Die Artikelnummer ist beim Großhandel mehrdeutig.',
  inactive_product: 'Der Artikel ist beim Großhandel nicht mehr aktiv.',
  redirect_refused: UNREADABLE,
  provider_error: 'Der Großhandel meldet einen Fehler. Versuch es später noch einmal.',
  empty_response: UNREADABLE,
  response_too_large: UNREADABLE,
  invalid_token: UNREADABLE,
  invalid_product: UNREADABLE,
  article_mismatch: 'Der Großhandel antwortet mit einem anderen Artikel.',
  price_on_request: 'Der Großhandel nennt den Preis nur auf Anfrage.',
  missing_price: 'Der Großhandel nennt keinen Preis.',
  invalid_amount: 'Der Preis des Großhandels ist nicht lesbar.',
  unknown_unit: 'Die Einheit des Großhandels ist keiner Einheit zugeordnet.',
  unsupported_currency: 'Der Großhandel nennt den Preis nicht in Euro.',
};
