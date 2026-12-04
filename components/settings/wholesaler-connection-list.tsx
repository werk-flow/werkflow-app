'use client';

import { Truck } from 'lucide-react';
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
          // A save or removal elsewhere starts the form again from the stored state.
          key={`${wholesaler.key}:${wholesaler.connection?.password.setAt ?? ''}:${wholesaler.connection?.clientSecret?.setAt ?? ''}`}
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
      icon={Truck}
      title="Noch keine Großhändler verfügbar"
      description="WerkFlow schaltet Großhändler einzeln frei. Sobald deiner dabei ist, richtest du hier den Zugang ein."
    />
  );
}
