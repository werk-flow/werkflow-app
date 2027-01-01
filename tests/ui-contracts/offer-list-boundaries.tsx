import { useState } from 'react';

import { AngeboteNav } from '@/components/angebote/angebote-nav';
import { OFFER_LIST } from '@/components/angebote/angebote-subpages';
import { OfferDraftFrame } from '@/components/angebote/offer-draft-frame';
import { OfferHeaderEdit } from '@/components/angebote/offer-header-dialog';
import { OfferHeaderFacts } from '@/components/angebote/offer-header-facts';
import { OffersContentLoading } from '@/components/angebote/offer-list-skeleton';
import { OfferRecord } from '@/components/angebote/offer-record';
import { OfferPreviewButton } from '@/components/angebote/offer-step-controls';
import { OfferSteps } from '@/components/angebote/offer-steps';
import { OfferPositionsSkeleton } from '@/components/angebote/offers-skeleton';
import { OffersContent } from '@/components/angebote/offers-content';
import { OrganizationProvider } from '@/components/organization/organization-context';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { KeptRecord } from '@/components/shared/kept-record';
import { ListPage } from '@/components/shared/list-page';
import { BannerProvider } from '@/components/ui/banner';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import type { ActionResult } from '@/lib/action-result';
import { parseOfferListQuery } from '@/lib/offers/list-page';
import {
  type OfferCostedSection,
  type OfferDetail,
  type OfferListEntry,
  type OfferPreview,
  type OfferRevision,
  offerStatusSchema,
} from '@/lib/offers/types';
import { offerExtraBlock, type OfferExtra } from '@/lib/orders/types';
import { z } from '@/lib/zod';
import { useSearchParams } from './list-navigation-service-boundaries';
import { answerReads } from './background-read-boundaries';

// The offer list as its page mounts it: the URL selects the rows, and each preview read waits until
// the spec answers it. `?neu=1` puts a newer offer first, `?umbenannt=1` renames the first customer,
// `?laden=1` holds the page's read, `?fehler=1` fails it, and a path below `/angebote/` shows the frame the catalogs share.
// On an offer's own path `?status=` and `?version=` show its page after a change of status, and `?fehler=1`
// fails a later read of it.
// Row changes come from `window.calendarContract.emit` (calendar-service-boundaries.tsx).
type PreviewResult = ActionResult<{ preview: OfferPreview }>;
declare global {
  interface Window {
    offerPreviewContract: {
      sections: OfferCostedSection[];
      requests: string[];
      answer: (index: number, result: PreviewResult) => void;
    };
  }
}
const pending: Array<(result: PreviewResult) => void> = [];
window.offerPreviewContract = {
  sections: [],
  requests: [],
  answer(index, result) {
    const settle = pending[index];
    if (!settle) throw new Error(`no pending preview read ${index}`);
    settle(result);
  },
};
const previewInput = z.object({ offerId: z.string() });
/** The `offer-preview` background read, held until the spec answers it. */
function readOfferPreviewContract(input: unknown): Promise<PreviewResult> {
  window.offerPreviewContract.requests.push(previewInput.parse(input).offerId);
  return new Promise((resolve) => pending.push(resolve));
}

const ORGANIZATION_ID = '20000000-0000-4000-8000-00000000000a';
const BERGER = { clientId: '94000000-0000-4000-8000-000000000001', clientName: 'Familie Berger' };
const LINDENHOF = {
  clientId: '94000000-0000-4000-8000-000000000002',
  clientName: 'Hausverwaltung Lindenhof GmbH',
};
const OFFERS: OfferListEntry[] = [
  {
    ...BERGER,
    id: 'offer-therme',
    offerNumber: 'ANG-2026-0042',
    title: 'Austausch Gastherme',
    status: 'gesendet',
    recipientName: null,
    validUntil: '2099-12-31',
  },
  {
    ...LINDENHOF,
    id: 'offer-steigleitung',
    offerNumber: 'ANG-2026-0041',
    title: 'Steigleitungen erneuern',
    status: 'entwurf',
    recipientName: 'WEG Lindenstraße 5',
    validUntil: '2099-11-30',
  },
];
const NEWER: OfferListEntry = {
  ...BERGER,
  id: 'offer-bad',
  offerNumber: 'ANG-2026-0043',
  title: 'Bad im Dachgeschoss',
  status: 'entwurf',
  recipientName: null,
  validUntil: '2099-12-31',
};

function OfferList(): React.JSX.Element {
  const params = Object.fromEntries(useSearchParams().entries());
  const query = parseOfferListQuery(params);
  // A read of the page brings new row objects for the same offers.
  const [read, setRead] = useState({ key: '', entries: OFFERS });
  const key = JSON.stringify(params);
  if (read.key !== key)
    setRead({
      key,
      entries: [...(params.neu ? [NEWER] : []), ...OFFERS]
        .filter(
          (offer) =>
            (!query.status || offer.status === query.status) &&
            (!query.clientId || offer.clientId === query.clientId) &&
            offer.title.toLocaleLowerCase('de').includes(query.search.toLocaleLowerCase('de')),
        )
        .map((offer) => ({
          ...offer,
          ...(params.umbenannt &&
            offer.clientId === BERGER.clientId && { clientName: 'Familie Berger-Lang' }),
        })),
    });
  return (
    <ListPage
      title={OFFER_LIST.title}
      nav={<AngeboteNav />}
      primary={{ kind: 'create', ...OFFER_LIST.primary }}
    >
      {params.laden ? (
        <OffersContentLoading />
      ) : (
        <OffersContent
          page={
            params.fehler ? null : { entries: read.entries, total: read.entries.length, hasAnyOffer: true }
          }
          query={query}
        />
      )}
    </ListPage>
  );
}

/** The offer as its page reads it; `missing` leaves out every fact an offer may lack, `number` replaces its number. */
function offerDetail(entry: OfferListEntry, params: URLSearchParams): OfferDetail {
  const missing = params.has('missing');
  return {
    ...entry,
    offerNumber: params.get('number') ?? entry.offerNumber,
    status: offerStatusSchema.catch(entry.status).parse(params.get('status')),
    version: Number(params.get('version') ?? 1),
    contentVersion: 1,
    client: { id: entry.clientId, name: entry.clientName },
    site: missing
      ? null
      : {
          id: 'site',
          name: 'Hinterhaus',
          address: 'Friedrich-Wilhelm-Straße 54, Innenhof, 10115 Berlin',
        },
    contact: missing ? null : { id: 'contact', name: 'Lea Schulz' },
    recipient: {
      id: 'recipient',
      name: entry.recipientName ?? entry.clientName,
      address: missing ? null : 'Wohnungseigentümergemeinschaftsverwaltung Lindenstraße 5',
      isDefault: false,
    },
    owner: missing ? null : { userId: 'owner', name: 'Kai Meier' },
    work: missing ? null : { kind: 'job', id: 'job', label: 'Sanierung Hinterhaus' },
    skontoTiers: missing
      ? []
      : [
          { prepaymentShareBasisPoints: 2000, skontoBasisPoints: 200 },
          { prepaymentShareBasisPoints: 5000, skontoBasisPoints: 300 },
        ],
    openingText: missing ? '' : 'Guten Tag,\n\nvielen Dank für die Anfrage.',
    closingText: missing ? '' : 'Viele Grüße\nKai Meier',
    sections: window.offerPreviewContract.sections,
  };
}

const REVISION: OfferRevision = {
  revision: 1,
  sentOn: '2026-11-30',
  channel: 'email',
  validUntil: '2099-12-31',
  grossCents: 581910,
  recipientName: 'Familie Berger',
  documentId: '96000000-0000-4000-8000-000000000001',
  sentBy: 'Kai Meier',
};
const SENT = Promise.resolve({ content: [], skontoTiers: [], organizationId: ORGANIZATION_ID });

const EXTRA: OfferExtra = {
  extraId: 'extra',
  title: 'Zusätzlicher Heizkörper im Bad',
  current: true,
  orderOfferNumber: 'ANG-2026-0040',
  work: { kind: 'job', id: 'job', number: 'A-2026-0007', title: 'Sanierung Hinterhaus', projectNumber: null },
};

/** `?extra=` names how the page read the Nachtrag: `current`, `outdated` or `failed`. */
function shownExtra(read: string | null): OfferExtra | null | 'failed' {
  if (read === 'failed') return read;
  return read ? { ...EXTRA, current: read === 'current' } : null;
}

/** The page of a draft after its first sent revision, or the record of a sent offer. */
function OfferPage({
  offer,
  positionsLoading,
  extra,
}: {
  offer: OfferDetail;
  positionsLoading: boolean;
  extra: OfferExtra | null | 'failed';
}) {
  return (
    <OfferSteps offer={offer} newest={REVISION} extraBlock={offerExtraBlock(extra)}>
      {offer.status === 'entwurf' ? (
        <OfferDraftFrame
          offer={offer}
          sentRevision={1}
          tools={
            <>
              <OfferHeaderEdit offer={offer} owners={[]} />
              <OfferPreviewButton />
            </>
          }
        >
          <OfferHeaderFacts offer={offer} />
          {positionsLoading && <OfferPositionsSkeleton sections={window.offerPreviewContract.sections} />}
        </OfferDraftFrame>
      ) : (
        <OfferRecord
          offer={offer}
          revisions={[REVISION]}
          decisions={{ acceptances: [], closing: null }}
          work={null}
          extra={extra}
          phone={{ contactId: 'contact', phone: '030 1234567', href: 'tel:0301234567' }}
          sent={SENT}
        />
      )}
    </OfferSteps>
  );
}

export function OfferListContractFixture(): React.JSX.Element {
  const params = useSearchParams();
  const detail = OFFERS.find((offer) => window.location.pathname === `/angebote/${offer.id}`);
  const catalog = window.location.pathname.startsWith('/angebote/');
  return (
    <BannerProvider>
      <OrganizationProvider
        initialMemberships={[
          {
            orgId: ORGANIZATION_ID,
            name: 'Musterbetrieb Haustechnik GmbH',
            uniqueCode: ORGANIZATION_ID,
            role: 'buero',
            joinedAt: '2026-09-01T00:00:00Z',
          },
        ]}
        initialActiveOrgId={ORGANIZATION_ID}
        initialActiveOrgCookieNeedsSync={false}
      >
        <OpenDialogProvider>
          <RealtimeProvider>
            {detail ? (
              <main className="[--shell-actions:--spacing(20)] md:[--shell-actions:0px]">
                <KeptRecord recordId={detail.id} failed={params.get('fehler') === '1'}>
                  {params.get('fehler') === '1' ? (
                    <p>Kein Angebot</p>
                  ) : (
                    <OfferPage
                      offer={offerDetail(detail, params)}
                      positionsLoading={params.get('positionsLoading') === '1'}
                      extra={shownExtra(params.get('extra'))}
                    />
                  )}
                </KeptRecord>
              </main>
            ) : catalog ? (
              <ListPage title="Angebote" nav={<AngeboteNav />} primary={null}>
                <p>Katalog</p>
              </ListPage>
            ) : (
              <OfferList />
            )}
          </RealtimeProvider>
        </OpenDialogProvider>
      </OrganizationProvider>
    </BannerProvider>
  );
}

answerReads({
  'offer-preview': (input) => readOfferPreviewContract(input),
});
