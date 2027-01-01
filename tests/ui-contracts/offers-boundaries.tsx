import { useEffect, useState } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';

import { CreateOfferDialog } from '@/components/angebote/create-offer-dialog';
import { OfferContentEditor } from '@/components/angebote/editor/offer-content-editor';
import { KeptRecord, KeptRecordRegion } from '@/components/shared/kept-record';
import { OfferDraftFrame } from '@/components/angebote/offer-draft-frame';
import { OfferHeaderEdit } from '@/components/angebote/offer-header-dialog';
import { OfferKi, OfferKiButton } from '@/components/angebote/offer-ki';
import { OfferRevisionDelivery } from '@/components/angebote/offer-revision-delivery';
import {
  OfferAcceptanceStep,
  OfferConversionStep,
  OfferDraftAcceptance,
  OfferPreviewButton,
  OfferToolsMenu,
} from '@/components/angebote/offer-step-controls';
import { OfferSteps } from '@/components/angebote/offer-steps';
import { OfferUnsavedProvider } from '@/components/angebote/offer-unsaved';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { useUserProfile } from '@/components/user/user-profile-context';
import { UserProfileProvider } from '@/components/user/user-profile-provider';
import type { RevisionContent } from '@/lib/offers/accepted-scope';
import type { SkontoTier } from '@/lib/offers/skonto-tiers';
import type { OfferCostedSection, OfferRevision, OfferWithCosts } from '@/lib/offers/types';
import type { OfferExtraBlock } from '@/lib/orders/types';

// „Angebot anlegen“: a press without title or customer marks both fields,
// focuses the first and sends nothing. „Angebotskopf bearbeiten“ of a draft
// offer saves against the version it opened with; the spec renders a newer
// version of the page as a refresh would. The content editor of the same
// draft starts without Titel; the spec renders its saved content as the
// save's revalidated page would. „Vorschau“ reads the PDF the spec routes.
// With `uiContractOfferSent` set before the bundle loads, the offer is sent
// as revision 1, „Bearbeiten“ starts revision 2 instead, and „Annahme
// erfassen“ records its Annahme with a Bedarfsposition to choose; with
// `uiContractOfferRevised` set too, revision 2 is a draft; with
// `uiContractOfferSkontoTiers` set too, revision 1 offers two „Skonto für
// Anzahlung“ tiers, of which the Annahme records one. With
// `uiContractOfferAccepted` set, the offer is accepted and „In Arbeit
// übernehmen“ converts it; the spec renders the page with its work.
// With `uiContractOfferLegacyRecipient` set, the draft's recorded default
// recipient is its Einsatzort's Hausverwaltung, as the rule before the
// customer became the default wrote it.
// `uiContractOfferMovedOnRender` renders the page after a send, a started
// revision or an Annahme: no action of the earlier state is offered any more.
// With `uiContractOfferKi` set, the organization has „Mit KI erstellen“.
// With `uiContractOfferDraftPage` set, the draft stands in its page's own frame.
// `uiContractOfferFailedRender` renders the page after a refresh that failed,
// `uiContractOfferOwnersFailedRender` after one that failed only for the office's members.
// `uiContractOfferExtraBlock` says why its Nachtrag keeps the offer from being sent or accepted;
// `uiContractOfferExtraRender` renders the page with another answer.
declare global {
  interface Window {
    uiContractOfferUserId?: string;
    uiContractOfferNoProfile?: boolean;
    uiContractOfferProfileId: string | null;
    uiContractOfferMovedOnRender: ((version: number) => void) | null;
    uiContractOfferSent?: boolean;
    uiContractOfferRevised?: boolean;
    uiContractOfferWork?: 'job' | 'project';
    uiContractOfferSkontoTiers?: boolean;
    uiContractOfferAccepted?: boolean;
    uiContractOfferLegacyRecipient?: boolean;
    uiContractOfferConvertedRender: ((version: number) => void) | null;
    uiContractOfferKi?: boolean;
    uiContractOfferDraftPage?: boolean;
    uiContractOfferFailedRender: ((failed: boolean) => void) | null;
    uiContractOfferOwnersFailedRender: ((failed: boolean) => void) | null;
    uiContractOfferExtraBlock?: OfferExtraBlock;
    uiContractOfferExtraRender: ((block: OfferExtraBlock) => void) | null;
    uiContractOfferServerRender: ((version: number) => void) | null;
    uiContractOfferContentRender: ((contentVersion: number, sections: OfferCostedSection[]) => void) | null;
  }
}

const OFFER: OfferWithCosts = {
  id: '95000000-0000-4000-8000-000000000001',
  offerNumber: 'ANG-2026-001',
  title: 'Austausch Gastherme',
  status: 'entwurf',
  version: 1,
  contentVersion: 1,
  validUntil: '2026-12-31',
  openingText: '',
  closingText: '',
  skontoTiers: [],
  client: { id: '94000000-0000-4000-8000-000000000001', name: 'WEG Lindenstraße 5' },
  site: null,
  contact: null,
  recipient: {
    id: '94000000-0000-4000-8000-000000000001',
    name: 'WEG Lindenstraße 5',
    address: null,
    isDefault: true,
  },
  owner: { userId: '93000000-0000-4000-8000-000000000001', name: 'Erika Musterfrau' },
  work: null,
  sections: [],
};

/** The draft with its Einsatzort's Hausverwaltung as recorded default recipient. */
const LEGACY_RECIPIENT_OFFER: OfferWithCosts = {
  ...OFFER,
  site: { id: '94000000-0000-4000-8000-000000000020', name: 'Haus Lindenstraße', address: 'Lindenstraße 5' },
  recipient: {
    id: '94000000-0000-4000-8000-000000000021',
    name: 'Hausverwaltung Lindenhof GmbH',
    address: null,
    isDefault: true,
  },
};

// Revision 1 as sent: a boiler, with a Neutralisationsbox and a Magnetfilter if needed.
const SENT_CONTENT: RevisionContent = [
  {
    number: '1',
    title: 'Wärmeerzeuger',
    netCents: 489000,
    positions: [
      {
        number: '1.1',
        kind: 'free',
        name: 'Gas-Brennwerttherme',
        description: '',
        quantity: '1',
        unit: 'piece',
        unitLabel: 'Stk',
        unitPriceCents: 489000,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 489000,
      },
      {
        number: '1.2',
        kind: 'free',
        name: 'Neutralisationsbox',
        description: '',
        quantity: '1',
        unit: 'piece',
        unitLabel: 'Stk',
        unitPriceCents: 18500,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 18500,
        positionType: 'bedarf',
      },
      {
        number: '1.3',
        kind: 'free',
        name: 'Magnetfilter',
        description: '',
        quantity: '1',
        unit: 'piece',
        unitLabel: 'Stk',
        unitPriceCents: 9500,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 9500,
        positionType: 'bedarf',
      },
    ],
  },
];

// Revision 1's „Skonto für Anzahlung“: 2 % Skonto at 20 % Anzahlung, 5 % at 50 %.
const SENT_TIERS: SkontoTier[] = [
  { prepaymentShareBasisPoints: 2000, skontoBasisPoints: 200 },
  { prepaymentShareBasisPoints: 5000, skontoBasisPoints: 500 },
];

const REVISION: OfferRevision = {
  revision: 1,
  sentOn: '2026-01-02',
  channel: 'email',
  validUntil: '2099-12-31',
  grossCents: 581910,
  recipientName: 'WEG Lindenstraße 5',
  documentId: '96000000-0000-4000-8000-000000000001',
  sentBy: 'Erika Musterfrau',
};

const OWNERS = [{ userId: '93000000-0000-4000-8000-000000000001', name: 'Erika Musterfrau' }];

type PageState = 'entwurf' | 'revidiert' | 'gesendet' | 'angenommen';

/** What the page shows of the offer's state; a change takes the controls of the earlier one away. */
function OfferControls({
  state,
  skontoTiers,
  header,
  ownersFailed,
}: {
  state: PageState | 'fertig';
  skontoTiers: SkontoTier[];
  header: OfferWithCosts;
  ownersFailed: boolean;
}) {
  const sent = { content: SENT_CONTENT, skontoTiers, organizationId: 'contract-organization' };
  if (state === 'fertig') return null;
  if (state === 'angenommen') {
    return (
      <>
        <OfferToolsMenu reasons={['annahme']} />
        <OfferConversionStep />
      </>
    );
  }
  if (state === 'gesendet') {
    return (
      <>
        <OfferToolsMenu revisable reasons={['abgelehnt', 'zurueckgezogen']} />
        <OfferAcceptanceStep sent={sent} detail="Revision 1 · gültig bis 31.12.2099" />
      </>
    );
  }
  if (state === 'revidiert') {
    return (
      <>
        <OfferDraftAcceptance sent={sent} />
        <OfferToolsMenu reasons={['abgelehnt', 'zurueckgezogen']} />
      </>
    );
  }
  return (
    <>
      <OfferHeaderEdit offer={header} owners={ownersFailed ? null : OWNERS} />
      <OfferPreviewButton />
    </>
  );
}

export function OffersContractFixture(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(1);
  const [content, setContent] = useState({
    contentVersion: window.uiContractContentStore?.version ?? 1,
    sections: OFFER.sections,
  });
  const [initial] = useState((): PageState => {
    if (window.uiContractOfferAccepted) return 'angenommen';
    if (!window.uiContractOfferSent) return 'entwurf';
    return window.uiContractOfferRevised ? 'revidiert' : 'gesendet';
  });
  const [skontoTiers] = useState(() => (window.uiContractOfferSkontoTiers === true ? SENT_TIERS : []));
  const [headerOffer] = useState(() =>
    window.uiContractSavedRelations
      ? {
          ...OFFER,
          site: LEGACY_RECIPIENT_OFFER.site,
          contact: { id: '94000000-0000-4000-8000-000000000030', name: 'Erika Musterfrau' },
          // Without access since, so no longer among the office's members below.
          owner: { userId: '93000000-0000-4000-8000-000000000002', name: 'Max Ehemalig' },
        }
      : window.uiContractOfferLegacyRecipient === true
        ? LEGACY_RECIPIENT_OFFER
        : OFFER,
  );
  const work = window.uiContractOfferWork
    ? { kind: window.uiContractOfferWork, id: 'contract-work', label: 'Heizung Hofweg' }
    : null;
  const [movedOn, setMovedOn] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ownersFailed, setOwnersFailed] = useState(false);
  const [extraBlock, setExtraBlock] = useState(window.uiContractOfferExtraBlock ?? null);
  // Only a send moves the draft on; from then on the page shows its revision.
  const shown = movedOn && initial === 'entwurf' ? 'gesendet' : initial;
  useEffect(() => {
    const moveOn = (next: number) => {
      setVersion(next);
      setMovedOn(true);
    };
    window.uiContractOfferMovedOnRender = moveOn;
    window.uiContractOfferConvertedRender = moveOn;
    window.uiContractOfferServerRender = setVersion;
    window.uiContractOfferFailedRender = setFailed;
    window.uiContractOfferOwnersFailedRender = setOwnersFailed;
    window.uiContractOfferExtraRender = setExtraBlock;
    window.uiContractOfferContentRender = (contentVersion, sections) =>
      setContent({ contentVersion, sections });
  }, []);
  const editor = <OfferContentEditor offer={{ ...OFFER, version, ...content }} />;
  const controls = (
    <OfferControls
      state={movedOn ? 'fertig' : initial}
      skontoTiers={skontoTiers}
      header={{ ...headerOffer, version }}
      ownersFailed={ownersFailed}
    />
  );
  const draft = window.uiContractOfferKi ? (
    <OfferKi
      organizationId="contract-organization"
      userId="93000000-0000-4000-8000-000000000001"
      role="buero"
      offer={{ id: OFFER.id, contentVersion: content.contentVersion, empty: content.sections.length === 0 }}
    >
      <OfferKiButton />
      {editor}
    </OfferKi>
  ) : (
    editor
  );
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <Button onClick={() => setOpen(true)}>Neues Angebot</Button>
        {open && <CreateOfferDialog onClose={() => setOpen(false)} />}
        <UserProfileProvider
          initialProfile={
            window.uiContractOfferNoProfile
              ? null
              : {
                  id: window.uiContractOfferUserId ?? '93000000-0000-4000-8000-000000000001',
                  firstName: null,
                  lastName: null,
                  email: 'office@example.test',
                  avatarPath: null,
                  avatarUrl: null,
                }
          }
        >
          <ProfileReady />
          <KeptRecord recordId={OFFER.id} failed={failed}>
            {failed ? (
              <p>Kein Angebot</p>
            ) : (
              <OfferUnsavedProvider>
                <OfferSteps
                  offer={{
                    ...OFFER,
                    ...content,
                    version,
                    work,
                    status: shown === 'revidiert' ? 'entwurf' : shown,
                  }}
                  newest={shown === 'entwurf' ? undefined : REVISION}
                  extraBlock={extraBlock}
                >
                  {window.uiContractOfferDraftPage ? (
                    <OfferDraftFrame offer={OFFER} sentRevision={0} tools={controls}>
                      {draft}
                    </OfferDraftFrame>
                  ) : (
                    <KeptRecordRegion>
                      {controls}
                      {draft}
                    </KeptRecordRegion>
                  )}
                </OfferSteps>
              </OfferUnsavedProvider>
            )}
          </KeptRecord>
        </UserProfileProvider>
      </main>
    </BannerProvider>
  );
}

/** Makes the real profile provider's completed hydration observable to the contract. */
function ProfileReady() {
  const { profile } = useUserProfile();
  useEffect(() => {
    window.uiContractOfferProfileId = profile?.id ?? null;
  }, [profile]);
  return null;
}

/** Leave the populated server form on screen until the contract releases its script. */
export function mountOfferEditorHydration(root: HTMLElement): void {
  const editor = (contentVersion: number, sections: OfferCostedSection[]) => (
    <BannerProvider>
      <UserProfileProvider>
        <ProfileReady />
        <OfferSteps offer={OFFER} newest={REVISION} extraBlock={null}>
          <OfferToolsMenu revisable reasons={['abgelehnt', 'zurueckgezogen']} />
        </OfferSteps>
        {[undefined, 2].map((replacedBy) => (
          <OfferRevisionDelivery
            key={replacedBy ?? 'newest'}
            offerId={OFFER.id}
            revision={REVISION.revision}
            recipientName={REVISION.recipientName}
            replacedBy={replacedBy}
          />
        ))}
        <OfferContentEditor offer={{ ...OFFER, contentVersion, sections }} />
      </UserProfileProvider>
    </BannerProvider>
  );
  const page = editor(OFFER.contentVersion, [
    { title: 'Montage', positions: [{ kind: 'text', name: 'Hinweis', description: 'Alt' }] },
  ]);
  root.innerHTML = renderToString(page);
  window.uiContractHydrateEditor = () => {
    const hydrated = hydrateRoot(root, page);
    window.uiContractOfferContentRender = (version, sections) => hydrated.render(editor(version, sections));
  };
}
