import { useEffect, useState, type ReactElement } from 'react';
import { WholesalerAccessFlags } from '@/components/settings/wholesaler-connection-flags';
import { WholesalerConnectionList } from '@/components/settings/wholesaler-connection-list';
import { WholesalerSettingsSkeleton } from '@/components/loading-states/wholesaler-settings-skeleton';
import type { SupplierOption, WholesalerConnectionView } from '@/lib/wholesaler-access/connection-input';

// Einstellungen → Großhändler with the two made-up wholesalers. A spec renders a newer read as a refresh would.
type WholesalerRead = {
  wholesalers: readonly WholesalerConnectionView[];
  suppliers: readonly SupplierOption[] | null;
};
declare global {
  interface Window {
    /** The first read: null for a failed one, left out for two wholesalers without a login. */
    wholesalerRead?: WholesalerRead | null;
    readWholesalers?: (read: WholesalerRead | null) => void;
    wholesalerKeyMissing?: boolean;
  }
}

const NOT_SET_UP: WholesalerRead = {
  wholesalers: [
    { key: 'nordrohr', name: 'Großhandel Nordrohr', passwordNeeded: true, connection: null },
    { key: 'westrohr', name: 'Großhandel Westrohr', passwordNeeded: false, connection: null },
  ],
  suppliers: [{ id: '00000000-0000-4000-8000-0000000000f1', name: 'Sanitär Musterlager' }],
};

export function WholesalerRoute({ loading }: { loading: boolean }): ReactElement {
  const [read, setRead] = useState(window.wholesalerRead === undefined ? NOT_SET_UP : window.wholesalerRead);
  useEffect(() => {
    window.readWholesalers = setRead;
  }, []);
  const canEdit = window.sidebarFitRole === 'admin';
  if (loading) return <WholesalerSettingsSkeleton canEdit={canEdit} />;
  if (canEdit)
    return (
      <WholesalerConnectionList
        organizationId="org-a"
        settings={read}
        canStoreSecrets={!window.wholesalerKeyMissing}
      />
    );
  const flags = read?.wholesalers.map(({ key, name, connection }) => ({
    key,
    name,
    connected: connection !== null,
  }));
  return <WholesalerAccessFlags flags={flags ?? null} />;
}
