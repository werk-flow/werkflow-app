import { parseClientListQuery, type ClientListQuery } from '@/lib/ui/client-list-query';
import { offerStatusSchema, type OfferListEntry, type OfferStatus } from './types';

export type OfferListQuery = ClientListQuery<OfferStatus>;

export type OfferPage = {
  entries: OfferListEntry[];
  /** Offers that match the filters and the search, before the page boundary. */
  total: number;
  /** False while the organization (or the filtered customer) has no offer at all. */
  hasAnyOffer: boolean;
};

/** URL state of `/angebote`. */
export const parseOfferListQuery = (params: Record<string, string | string[] | undefined>): OfferListQuery =>
  parseClientListQuery(params, offerStatusSchema);
