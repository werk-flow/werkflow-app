import { StatusPill } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { WholesalerAccessFlag } from '@/lib/wholesaler-access/connection-input';
import { NoWholesalers } from './wholesaler-connection-list';

/** Büro's view of the „Großhändler“ section: whether a login is stored, nothing more. */
export function WholesalerAccessFlags({ flags }: { flags: readonly WholesalerAccessFlag[] }) {
  if (flags.length === 0) return <NoWholesalers />;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Großhändler-Zugänge</CardTitle>
        <CardDescription>Die Zugangsdaten richtet ein Admin ein.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {flags.map((flag) => (
            <li key={flag.key} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <span className="text-sm font-medium">{flag.name}</span>
              <StatusPill domain="wholesalerAccess" state={flag.connected ? 'set_up' : 'missing'}>
                {flag.connected ? 'Zugang eingerichtet: ja' : 'Zugang eingerichtet: nein'}
              </StatusPill>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
