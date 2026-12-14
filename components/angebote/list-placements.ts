import type { InsertPlacement } from '@/hooks/use-optimistic-list';
import { compareByName } from '@/lib/format/name-order';
import type { PackageListEntry } from '@/lib/price-catalog/packages';
import type { TextBlockListEntry } from '@/lib/price-catalog/text-blocks';

// Where a new or restored catalog entry lands (realtime-and-caching.md, "A create lands in place").
// Both readers page their lists by name; every row of the page sorts by the name the entry carries.

export const TEXT_BLOCK_PLACEMENT: InsertPlacement<TextBlockListEntry> = {
  strategy: 'client-key',
  compare: compareByName,
};

export const PACKAGE_PLACEMENT: InsertPlacement<PackageListEntry> = {
  strategy: 'client-key',
  compare: compareByName,
};
