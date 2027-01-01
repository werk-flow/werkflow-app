import { OfferWorkLink } from '@/components/angebote/offer-work-link';
import { RegionLoadError } from '@/components/shared/region-load-error';
import type { OfferExtra } from '@/lib/orders/types';

/**
 * On a Nachtragsangebot's page: the Nachtrag it prices, the work and the
 * order it changes, or its Festpreis, and what its Annahme records.
 */
export function OfferExtraNote({ extra }: { extra: OfferExtra }) {
  return (
    <div className="space-y-1 text-sm wrap-anywhere">
      <p className="font-medium">{`Nachtragsangebot zum Nachtrag „${extra.title}“`}</p>
      <p className="text-muted-foreground">
        {'Auf '}
        <OfferWorkLink work={extra.work} nachweise />
        {extra.orderOfferNumber === null
          ? ', mit Festpreis. Die Annahme setzt den Nachtrag auf „Mit dem Kunden vereinbart“. Der Festpreis bleibt, wie er ist; freigegeben wird der Umfang neben ihm abgerechnet.'
          : `, Auftrag aus Angebot ${extra.orderOfferNumber}. Die Annahme setzt den Nachtrag auf „Mit dem Kunden vereinbart“ und fügt seinen Umfang dem Auftrag als Änderung hinzu.`}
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

export function OfferExtraFailure() {
  return (
    <RegionLoadError title="Der Nachtrag ist gerade nicht erreichbar">
      Ob das Angebot ein Nachtragsangebot ist, konnte nicht geladen werden.
    </RegionLoadError>
  );
}
