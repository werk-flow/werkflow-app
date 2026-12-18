import type { ReactNode } from 'react';
import { StatusPill } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { WholesalerAccessFlag } from '@/lib/wholesaler-access/connection-input';
import { NoWholesalers } from './no-wholesalers';

/** Büro's view of the „Großhändler“ section: whether a login is stored, nothing more. */
export function WholesalerAccessFlags({ flags }: { flags: readonly WholesalerAccessFlag[] }) {
  if (flags.length === 0) return <NoWholesalers />;
  return (
    <WholesalerAccessFlagsFrame>
      {flags.map((flag) => (
        <WholesalerAccessFlagRow
          key={flag.key}
          name={flag.name}
          pill={
            <StatusPill domain="wholesalerAccess" state={flag.connected ? 'set_up' : 'missing'}>
              {flag.connected ? WHOLESALER_ACCESS_FLAG_TEXT.yes : WHOLESALER_ACCESS_FLAG_TEXT.no}
            </StatusPill>
          }
        />
      ))}
    </WholesalerAccessFlagsFrame>
  );
}

/** What a row's pill says. */
export const WHOLESALER_ACCESS_FLAG_TEXT = {
  yes: 'Zugang eingerichtet: ja',
  no: 'Zugang eingerichtet: nein',
} as const;

/** Büro's card, one row per offered wholesaler; the loading screen draws the same. */
export function WholesalerAccessFlagsFrame({ children }: { children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Großhändler-Zugänge</CardTitle>
        <CardDescription>Die Zugangsdaten richtet ein Admin ein.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">{children}</ul>
      </CardContent>
    </Card>
  );
}

export function WholesalerAccessFlagRow({ name, pill }: { name: ReactNode; pill: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3">
      <span className="text-sm font-medium">{name}</span>
      {pill}
    </li>
  );
}
