import type { InsertPlacement } from '@/hooks/use-optimistic-list';
import { compareByName } from '@/lib/format/name-order';
import type { CapabilityDefinition } from '@/lib/qualifications/types';
import type { WorkTemplateSummary } from '@/lib/work-templates/types';

// Where a new Arbeitsvorlage or quick-created option lands (realtime-and-caching.md, "A create lands in place").

/** Last changed first: a new template carries the client's clock and leads, as the confirmed one will. */
export const WORK_TEMPLATE_PLACEMENT: InsertPlacement<WorkTemplateSummary> = {
  strategy: 'server-time',
  compare: (left, right) => right.updatedAt.localeCompare(left.updatedAt),
};

/** The qualification picker by kind, then by the name the quick create carries, as the workspace reader orders it. */
export const CAPABILITY_OPTION_PLACEMENT: InsertPlacement<CapabilityDefinition> = {
  strategy: 'client-key',
  compare: (left, right) => left.kind.localeCompare(right.kind) || compareByName(left, right),
};
