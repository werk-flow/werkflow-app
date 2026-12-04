import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { WholesalerAccessFlags } from '@/components/settings/wholesaler-connection-flags';
import { WholesalerConnectionList } from '@/components/settings/wholesaler-connection-list';
import {
  readWholesalerAccessFlags,
  readWholesalerConnectionSettings,
} from '@/lib/wholesaler-access/connection-read';
import { hasWholesalerAccessKey } from '@/lib/wholesaler-access/secret-box';
import { isManagerRole } from '@/lib/roles';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';

// Admin and Büro open this section; an employee goes to their profile
// (lib/settings/sections.ts). Admin edits the logins, Büro sees only whether
// one is stored. No reader here returns a secret.
export default async function GrosshaendlerSettingsPage() {
  const { userId, membership } = await readSettingsSectionMembership('grosshaendler');
  const context = {
    userId,
    orgId: membership.orgId,
    role: membership.role,
    isManagerOrAbove: isManagerRole(membership.role),
  };
  // A save or removal in another session reads the route again; the signal carries no login data.
  if (membership.role !== 'admin') {
    const flags = await readWholesalerAccessFlags(context).catch(() => null);
    if (!flags) return <LoadError />;
    return (
      <>
        <LiveRouteRefresh tables={['inventory_supplier_connection_signals']} />
        <WholesalerAccessFlags flags={flags} />
      </>
    );
  }
  const settings = await readWholesalerConnectionSettings(context).catch(() => null);
  if (!settings) return <LoadError />;
  return (
    <>
      {/* The supplier choice follows suppliers created elsewhere, such as in Inventar. */}
      <LiveRouteRefresh tables={['inventory_supplier_connection_signals', 'inventory_suppliers']} />
      <WholesalerConnectionList
        key={membership.orgId}
        organizationId={membership.orgId}
        wholesalers={settings.wholesalers}
        suppliers={settings.suppliers}
        canStoreSecrets={hasWholesalerAccessKey()}
      />
    </>
  );
}

function LoadError() {
  return (
    <RegionLoadError title="Großhändler-Zugänge nicht geladen">
      Die Zugänge sind gerade nicht erreichbar. Versuche es in einem Moment erneut.
    </RegionLoadError>
  );
}
