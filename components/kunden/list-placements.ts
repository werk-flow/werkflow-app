import type { InsertPlacement } from '@/hooks/use-optimistic-list';
import type { ClientContact, ClientSite } from '@/lib/clients/types';
import type { CustomerListItem } from '@/lib/clients/list-page';
import { compareRelations } from '@/lib/clients/relation-echo';
import { compareByName } from '@/lib/format/name-order';

// Where a new row of the Kunden lists lands (realtime-and-caching.md, "A create lands in place").

/** The customer list sorts by the name the dialog carries. */
export const CLIENT_PLACEMENT: InsertPlacement<CustomerListItem> = {
  strategy: 'client-key',
  compare: compareByName,
};

/**
 * A customer's contacts and sites, primary first, then by name. A save that
 * makes a row primary takes the mark from its holder in the same list
 * (`demotePrimaryHolders`), so both rows sort by their new mark at once.
 */
export const CONTACT_PLACEMENT: InsertPlacement<ClientContact> = {
  strategy: 'client-key',
  compare: compareRelations,
};
export const SITE_PLACEMENT: InsertPlacement<ClientSite> = {
  strategy: 'client-key',
  compare: compareRelations,
};
