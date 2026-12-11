'use client';

import { EmptyState } from '@/components/ui/empty-state';
import type { SupplierOption, WholesalerConnectionView } from '@/lib/wholesaler-access/connection-input';
import { WholesalerConnectionCard } from './wholesaler-connection-card';

/** The Admin's „Großhändler“ section: one login form per wholesaler WerkFlow offers. */
export function WholesalerConnectionList({
  organizationId,
  wholesalers,
  suppliers,
  canStoreSecrets,
}: {
  organizationId: string;
  wholesalers: readonly WholesalerConnectionView[];
  /** Null when the organization has more suppliers than the choice lists. */
  suppliers: readonly SupplierOption[] | null;
  canStoreSecrets: boolean;
}) {
  if (wholesalers.length === 0) return <NoWholesalers />;
  return (
    <div className="space-y-6">
      {wholesalers.map((wholesaler) => (
        <WholesalerConnectionCard
          // Any save or removal, also another session's, starts the form again from the stored state.
          key={`${wholesaler.key}:${wholesaler.connection?.id ?? ''}:${wholesaler.connection?.revision ?? ''}`}
          organizationId={organizationId}
          wholesaler={wholesaler}
          suppliers={suppliers}
          canStoreSecrets={canStoreSecrets}
        />
      ))}
    </div>
  );
}

export function NoWholesalers() {
  return (
    <EmptyState
      title="Noch keine Großhändler verfügbar"
      reason="WerkFlow schaltet Großhändler einzeln frei, und für deine Organisation ist noch keiner dabei."
      nextStep="Sobald deiner dabei ist, richtest du hier den Zugang ein."
    />
  );
}
