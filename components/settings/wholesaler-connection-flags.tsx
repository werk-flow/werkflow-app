'use client';

import { FormGroupsLayout, FormLayout } from '@/components/shared/form-layout';
import { useGroupRead } from '@/hooks/use-group-read';
import type { WholesalerAccessFlag } from '@/lib/wholesaler-access/connection-input';
import { NO_WHOLESALERS, WHOLESALERS_NOT_LOADED } from './no-wholesalers';
import { useSettingsHeader } from './use-settings-header';
import { WHOLESALER_ACCESS_GROUP, WholesalerAccessRows } from './wholesaler-connection-parts';

/** Büro's view of the „Großhändler“ section: whether a login is stored, nothing more. */
export function WholesalerAccessFlags({
  flags,
}: {
  /** Null when the read failed. */
  flags: readonly WholesalerAccessFlag[] | null;
}) {
  const header = useSettingsHeader('grosshaendler');
  const { shown, stale } = useGroupRead(flags);
  // An empty list holds nothing worth keeping, so a failed refresh shows itself.
  if (!shown || (stale.stale && shown.length === 0))
    return <FormLayout header={header} state={WHOLESALERS_NOT_LOADED} />;
  if (shown.length === 0)
    return <FormLayout header={header} state={{ kind: 'empty', empty: NO_WHOLESALERS }} />;
  const content = <WholesalerAccessRows rows={shown} />;
  return (
    <FormGroupsLayout
      header={header}
      groups={[{ ...WHOLESALER_ACCESS_GROUP, stale, state: { kind: 'read', content } }]}
    />
  );
}
