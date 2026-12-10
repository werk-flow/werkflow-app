import { OfferWorkLink } from '@/components/angebote/offer-work-link';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import type { OfferExtra } from '@/lib/orders/types';

/**
 * On a Nachtragsangebot's page: the Nachtrag it prices, the work and the
 * order it changes, and what its Annahme records.
 */
export function OfferExtraNote({ extra }: { extra: OfferExtra }) {
  return (
    <div className="space-y-1 rounded-lg border bg-card p-4 text-sm shadow-xs wrap-anywhere">
      <LiveRouteRefresh tables={['work_artifacts']} />
      <p className="font-medium">{`Nachtragsangebot zum Nachtrag „${extra.title}“`}</p>
      <p className="text-muted-foreground">
        {'Auf '}
        <OfferWorkLink work={extra.work} />
        {`, Auftrag aus Angebot ${extra.orderOfferNumber}. Die Annahme setzt den Nachtrag auf „Mit dem Kunden vereinbart“ und fügt seinen Umfang dem Auftrag als Änderung hinzu.`}
      </p>
      {!extra.current && (
        <p className="font-medium text-warning-text">
          Der Nachweis hat inzwischen eine neue Fassung. Dieses Nachtragsangebot lässt sich nicht mehr senden
          oder annehmen; erstelle beim Nachtrag ein neues.
        </p>
      )}
    </div>
  );
}
