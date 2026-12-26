import type { ComponentProps } from 'react';
import { ButtonRow } from '@/components/ui/button';
import { openCall, openRoute } from '@/components/ways-out';
import { CALL, callLabel, ROUTE, routeLabel } from '@/heute-messages';
import { callOf } from '@/heute/visits';

/** The ways to a visit by road and by phone, each only where there is an address or a number for it. */
export function VisitWays({
  visit,
}: {
  visit: Parameters<typeof callOf>[0] & { readonly siteAddress: string | null };
}) {
  const { siteAddress } = visit;
  const call = callOf(visit);
  const ways: ComponentProps<typeof ButtonRow>['buttons'][number][] = [];
  if (siteAddress)
    ways.push({
      label: ROUTE,
      spoken: routeLabel(siteAddress),
      symbol: 'navigation',
      variant: 'outline',
      onPress: () => openRoute(siteAddress),
    });
  if (call)
    ways.push({
      label: CALL,
      spoken: callLabel(call.name),
      symbol: 'phone',
      variant: 'outline',
      onPress: () => openCall(call),
    });
  return ways.length > 0 && <ButtonRow equal buttons={ways} />;
}
