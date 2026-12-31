import { CheckCircle2, Pencil } from 'lucide-react';
import { Suspense } from 'react';

import { OfferContentEditor } from '@/components/angebote/editor/offer-content-editor';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { Section } from '@/components/shared/section';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import type { getManagerAssigneeOptions } from '@/lib/members/profile-name';
import type { OfferAiDraftNote } from '@/lib/offers/ai-draft';
import type { OfferDecisions, OfferRevision, OfferWithCosts } from '@/lib/offers/types';
import type { OfferExtra } from '@/lib/orders/types';
import type { AcceptanceRevision } from './offer-acceptance-dialog';
import { OfferAiDraftLabel } from './offer-ai-draft-label';
import { hasOfferDecision, OfferDecision } from './offer-decision';
import { OfferDraftFrame } from './offer-draft-frame';
import { OfferExtraFailure, OfferExtraNote } from './offer-extra-note';
import { EditOfferHeaderButton } from './offer-header-dialog';
import { OfferHeaderFacts } from './offer-header-facts';
import { OfferKiButton } from './offer-ki';
import { SentRevisionFailure } from './offer-record';
import { OfferRevisions } from './offer-revisions';
import { OfferDraftAcceptance, OfferPreviewButton, OfferToolsMenu } from './offer-step-controls';
import { OfferPositionsSkeleton } from './offers-skeleton';

type Owners = ReturnType<typeof getManagerAssigneeOptions>;
type SentRead = Promise<AcceptanceRevision | null | 'failed'>;
type AiDraftRead = Promise<OfferAiDraftNote | null | 'failed'>;

/** An offer in „Entwurf“: its header to read, what an earlier revision still waits for, and the form of its positions. */
export function OfferDraft({
  offer,
  revisions,
  decisions,
  extra,
  sent,
  owners,
  aiDraft,
  kiStart,
}: {
  offer: OfferWithCosts;
  revisions: readonly OfferRevision[];
  decisions: OfferDecisions;
  extra: OfferExtra | null | 'failed';
  sent: SentRead;
  owners: Owners;
  aiDraft: AiDraftRead;
  /** The organization has WerkFlow KI, which an empty draft offers as a start. */
  kiStart: boolean;
}) {
  const [newest] = revisions;
  return (
    <OfferDraftFrame offer={offer} sentRevision={newest?.revision ?? 0}>
      <div className="flex flex-wrap items-center gap-2">
        <Suspense
          fallback={
            <ButtonSkeleton variant="outline">
              <Pencil />
              Bearbeiten
            </ButtonSkeleton>
          }
        >
          <HeaderEdit offer={offer} owners={owners} />
        </Suspense>
        <OfferPreviewButton />
        <OfferKiButton />
      </div>
      <Suspense fallback={null}>
        <OwnersFailure owners={owners} />
      </Suspense>
      {extra === 'failed' ? <OfferExtraFailure /> : extra && <OfferExtraNote extra={extra} />}
      <OfferHeaderFacts offer={offer} />
      {hasOfferDecision(decisions) && (
        <Section
          title="Entscheidung des Kunden"
          state={{ kind: 'ready', content: <OfferDecision decisions={decisions} work={null} /> }}
        />
      )}
      {newest && <SentRevisions offerId={offer.id} newest={newest} revisions={revisions} sent={sent} />}
      <Suspense fallback={<OfferPositionsSkeleton sections={offer.sections} kiStart={kiStart} />}>
        <Positions offer={offer} aiDraft={aiDraft} />
      </Suspense>
    </OfferDraftFrame>
  );
}

async function HeaderEdit({ offer, owners }: { offer: OfferWithCosts; owners: Owners }) {
  const members = await owners;
  return members.success && <EditOfferHeaderButton offer={offer} owners={members.options} />;
}

async function OwnersFailure({ owners }: { owners: Owners }) {
  if ((await owners).success) return null;
  // The offer stays on screen; only its editing waits for the office's members.
  return (
    <RegionLoadError title="Bearbeiten ist gerade nicht möglich">
      Die Personen des Büros konnten nicht geladen werden.
    </RegionLoadError>
  );
}

/** The customer still decides on the newest sent revision while its successor is a draft. */
function SentRevisions({
  offerId,
  newest,
  revisions,
  sent,
}: {
  offerId: string;
  newest: OfferRevision;
  revisions: readonly OfferRevision[];
  sent: SentRead;
}) {
  return (
    <Section
      title="Gesendete Revisionen"
      note={`Du bearbeitest Revision ${newest.revision + 1}. Bis du sie als gesendet festhältst, bleibt Revision ${newest.revision} die zuletzt gesendete.`}
      state={{
        kind: 'ready',
        content: (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Suspense
                fallback={
                  <ButtonSkeleton variant="outline">
                    <CheckCircle2 />
                    Annahme erfassen
                  </ButtonSkeleton>
                }
              >
                <DraftAcceptance sent={sent} />
              </Suspense>
              <OfferToolsMenu reasons={['abgelehnt', 'zurueckgezogen']} />
            </div>
            <OfferRevisions offerId={offerId} revisions={revisions} />
          </div>
        ),
      }}
    />
  );
}

async function DraftAcceptance({ sent }: { sent: SentRead }) {
  const awaited = await sent;
  if (awaited === 'failed') return <SentRevisionFailure />;
  return awaited && <OfferDraftAcceptance sent={awaited} />;
}

/** The note says how far to trust the positions, so they wait for it. */
async function Positions({ offer, aiDraft }: { offer: OfferWithCosts; aiDraft: AiDraftRead }) {
  const note = await aiDraft;
  return (
    <div className="space-y-4">
      {note === 'failed' ? (
        <RegionLoadError title="Ob das Angebot ein KI-Entwurf ist, ist gerade unklar">
          Prüf Titel, Positionen und Preise, bevor du sendest, und versuche es in einem Moment erneut.
        </RegionLoadError>
      ) : (
        note && <OfferAiDraftLabel note={note} />
      )}
      <OfferContentEditor key={offer.id} offer={offer} />
    </div>
  );
}
