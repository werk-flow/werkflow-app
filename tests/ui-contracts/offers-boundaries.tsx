import { useEffect, useState } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';

import { CreateOfferDialog } from '@/components/angebote/create-offer-dialog';
import { AcceptOfferButton } from '@/components/angebote/offer-acceptance-dialog';
import { ConvertOfferButton } from '@/components/angebote/offer-conversion-dialog';
import { OfferReasonButton } from '@/components/angebote/offer-decision-reason';
import { OfferContentEditor } from '@/components/angebote/editor/offer-content-editor';
import { EditOfferHeaderButton } from '@/components/angebote/offer-header-dialog';
import { StartOfferRevisionButton } from '@/components/angebote/offer-revision-start';
import { OfferSendActions } from '@/components/angebote/offer-sending';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { UserProfileProvider, useUserProfile } from '@/components/user/user-profile-context';
import type { RevisionContent } from '@/lib/offers/accepted-scope';
import type { SkontoTier } from '@/lib/offers/skonto-tiers';
import type { OfferCostedSection, OfferWithCosts } from '@/lib/offers/types';

// „Angebot anlegen“: a press without title or customer marks both fields,
// focuses the first and sends nothing. „Angebotskopf bearbeiten“ of a draft
// offer saves against the version it opened with; the spec renders a newer
// version of the page as a refresh would. The content editor of the same
// draft starts without Titel; the spec renders its saved content as the
// save's revalidated page would. „Vorschau“ reads the PDF the spec routes.
// With `uiContractOfferSent` set before the bundle loads, the offer is sent
// as revision 1, „Bearbeiten“ starts revision 2 instead, and „Annahme
// erfassen“ records its Annahme with a Bedarfsposition to choose; with
// `uiContractOfferSkontoTiers` set too, revision 1 offers two „Skonto für
// Anzahlung“ tiers, of which the Annahme records one. With
// `uiContractOfferAccepted` set, the offer is accepted and „In Arbeit
// übernehmen“ converts it; the spec renders the page with its work.
// With `uiContractOfferLegacyRecipient` set, the draft's recorded default
// recipient is its Einsatzort's Hausverwaltung, as the rule before the
// customer became the default wrote it.
// `uiContractOfferMovedOnRender` renders the page after a send, a started
// revision or an Annahme: no action of the earlier state is offered any more.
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

export function OffersContractFixture(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(1);
  const [content, setContent] = useState({
    contentVersion: window.uiContractContentStore?.version ?? 1,
    sections: OFFER.sections,
  });
  const [sent] = useState(() => window.uiContractOfferSent === true);
  const [skontoTiers] = useState(() => (window.uiContractOfferSkontoTiers === true ? SENT_TIERS : []));
  const [accepted] = useState(() => window.uiContractOfferAccepted === true);
  const [headerOffer] = useState(() =>
    window.uiContractSavedRelations
      ? {
          ...OFFER,
          site: LEGACY_RECIPIENT_OFFER.site,
          contact: { id: '94000000-0000-4000-8000-000000000030', name: 'Erika Musterfrau' },
        }
      : window.uiContractOfferLegacyRecipient === true
        ? LEGACY_RECIPIENT_OFFER
        : OFFER,
  );
  const status = window.uiContractOfferRevised ? 'entwurf' : 'gesendet';
  const work = window.uiContractOfferWork
    ? { kind: window.uiContractOfferWork, id: 'contract-work', label: 'Heizung Hofweg' }
    : null;
  const [converted, setConverted] = useState(false);
  const [movedOn, setMovedOn] = useState(false);
  useEffect(() => {
    window.uiContractOfferMovedOnRender = (next) => {
      setVersion(next);
      setMovedOn(true);
    };
    window.uiContractOfferConvertedRender = (next) => {
      setVersion(next);
      setConverted(true);
    };
    window.uiContractOfferServerRender = setVersion;
    window.uiContractOfferContentRender = (contentVersion, sections) =>
      setContent({ contentVersion, sections });
  }, []);
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <Button onClick={() => setOpen(true)}>Neues Angebot</Button>
        {open && <CreateOfferDialog onClose={() => setOpen(false)} />}
        {accepted && (
          <>
            <ConvertOfferButton offer={{ ...OFFER, version, work }} converted={converted} />
            <OfferReasonButton offer={{ ...OFFER, version, status: 'angenommen' }} step="annahme" />
          </>
        )}
        {sent ? (
          <>
            <StartOfferRevisionButton offer={{ ...OFFER, version }} sentRevision={1} startable={!movedOn} />
            <OfferReasonButton offer={{ ...OFFER, status, version }} step="abgelehnt" />
            <OfferReasonButton offer={{ ...OFFER, status, version }} step="zurueckgezogen" />
            <AcceptOfferButton
              offer={{ ...OFFER, status, version }}
              revision={{ revision: 1, sentOn: '2026-01-02', validUntil: '2099-12-31' }}
              sent={
                movedOn
                  ? null
                  : { content: SENT_CONTENT, skontoTiers, organizationId: 'contract-organization' }
              }
            />
          </>
        ) : (
          <EditOfferHeaderButton
            offer={{ ...headerOffer, version }}
            owners={[{ userId: '93000000-0000-4000-8000-000000000001', name: 'Erika Musterfrau' }]}
          />
        )}
        <OfferSendActions offer={{ ...OFFER, version, ...content }} sendable={!sent && !movedOn} />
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
          <OfferContentEditor offer={{ ...OFFER, version, ...content }} />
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
