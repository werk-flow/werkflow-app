import { CheckCircle2 } from 'lucide-react';
import { Suspense, use } from 'react';

import { RecordNextStep } from '@/components/shared/record-groups';
import { RegionLoadError } from '@/components/shared/region-load-error';
import type { OfferDetail, OfferRevision } from '@/lib/offers/types';
import { offerExtraBlock, type OfferExtra, type OfferWork } from '@/lib/orders/types';
import { formatGermanDate } from '@/lib/utils';
import type { AcceptanceRevision } from './offer-acceptance-dialog';
import { OfferExtraFailure, OfferExtraNote } from './offer-extra-note';
import { OfferAcceptanceStep, OfferConversionStep } from './offer-step-controls';

export type SentRead = Promise<AcceptanceRevision | null | 'failed'>;

/** The step waits for the revision's frozen content; its words are known before. */
function AcceptanceStep({ sent, detail }: { sent: SentRead; detail: string }) {
  const awaited = use(sent);
  if (awaited === 'failed') return <SentRevisionFailure />;
  return awaited && <OfferAcceptanceStep sent={awaited} detail={detail} />;
}

export function SentRevisionFailure() {
  return (
    <RegionLoadError title="Annahme erfassen ist gerade nicht möglich">
      Die gesendete Revision konnte nicht geladen werden.
    </RegionLoadError>
  );
}

function awaitedOfferStep({
  offer,
  newest,
  work,
  extra,
  convertible,
  sent,
}: {
  offer: OfferDetail;
  work: OfferWork | null | 'failed';
  extra: OfferExtra | null | 'failed';
  sent: SentRead;
  newest: OfferRevision | undefined;
  convertible: boolean;
}) {
  if (offer.status === 'gesendet' && newest && !offerExtraBlock(extra)) {
    const detail = `Revision ${newest.revision} · gültig bis ${formatGermanDate(newest.validUntil)}`;
    return (
      <Suspense
        fallback={
          <RecordNextStep
            step={{
              kind: 'loading',
              title: 'Entscheidung des Kunden',
              detail,
              action: { label: 'Annahme erfassen', icon: CheckCircle2 },
            }}
          />
        }
      >
        <AcceptanceStep sent={sent} detail={detail} />
      </Suspense>
    );
  }
  if (offer.status === 'angenommen' && work === 'failed') {
    return (
      <RegionLoadError title="In Arbeit übernehmen ist gerade nicht möglich">
        Ob aus dem Angebot schon Arbeit entstanden ist, konnte nicht geladen werden.
      </RegionLoadError>
    );
  }
  return convertible ? <OfferConversionStep /> : null;
}

/** The step a sent offer waits for. The note says what it changes, so it stands above it. */
export function offerNextStep(props: Parameters<typeof awaitedOfferStep>[0]) {
  const { extra } = props;
  const step = awaitedOfferStep(props);
  if (!step && !extra) return {};
  return {
    next: {
      region: (
        <div className="space-y-4">
          {extra === 'failed' ? <OfferExtraFailure /> : extra && <OfferExtraNote extra={extra} />}
          {step}
        </div>
      ),
    },
  };
}
