'use client';

import { FormGroupsPage, FormLayout } from '@/components/shared/form-layout';
import { useGroupRead } from '@/hooks/use-group-read';
import type { SupplierOption, WholesalerConnectionView } from '@/lib/wholesaler-access/connection-input';
import { NO_WHOLESALERS, WHOLESALERS_NOT_LOADED } from './no-wholesalers';
import { useSettingsHeader } from './use-settings-header';
import { WholesalerConnectionCard } from './wholesaler-connection-card';

/** The Admin's „Großhändler“ section: one login form per wholesaler WerkFlow offers. */
export function WholesalerConnectionList({
  organizationId,
  settings,
  canStoreSecrets,
}: {
  organizationId: string;
  /** Null when the read failed. Its `suppliers` are null when the organization has more than the choice lists. */
  settings: {
    wholesalers: readonly WholesalerConnectionView[];
    suppliers: readonly SupplierOption[] | null;
  } | null;
  canStoreSecrets: boolean;
}) {
  const header = useSettingsHeader('grosshaendler');
  const { shown, stale } = useGroupRead(settings);
  // An empty list holds nothing worth keeping, so a failed refresh shows itself.
  if (!shown || (stale.stale && shown.wholesalers.length === 0))
    return <FormLayout header={header} state={WHOLESALERS_NOT_LOADED} />;
  const { wholesalers, suppliers } = shown;
  if (wholesalers.length === 0)
    return <FormLayout header={header} state={{ kind: 'empty', empty: NO_WHOLESALERS }} />;
  // The form a visitor comes for: the first login still missing.
  const primary = wholesalers.find(({ connection }) => !connection) ?? wholesalers[0];
  return (
    <FormGroupsPage header={header}>
      {wholesalers.map((wholesaler, index) => (
        <WholesalerConnectionCard
          // Any save or removal, also another session's, starts the form again from the stored state.
          key={`${wholesaler.key}:${wholesaler.connection?.id ?? ''}:${wholesaler.connection?.revision ?? ''}`}
          organizationId={organizationId}
          wholesaler={wholesaler}
          suppliers={suppliers}
          canStoreSecrets={canStoreSecrets}
          first={index === 0}
          primary={wholesaler === primary}
          stale={stale}
        />
      ))}
    </FormGroupsPage>
  );
}
