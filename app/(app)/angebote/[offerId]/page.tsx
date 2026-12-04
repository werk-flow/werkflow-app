import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { OfferContentEditor } from '@/components/angebote/editor/offer-content-editor';
import { AcceptOfferButton } from '@/components/angebote/offer-acceptance-dialog';
import { OfferAiDraftLabel } from '@/components/angebote/offer-ai-draft-label';
import { ConvertOfferButton } from '@/components/angebote/offer-conversion-dialog';
import { OfferDecision } from '@/components/angebote/offer-decision';
import { OfferExtraNote } from '@/components/angebote/offer-extra-note';
import { OfferReasonButton } from '@/components/angebote/offer-decision-reason';
import { EditOfferHeaderButton } from '@/components/angebote/offer-header-dialog';
import { OfferHeaderFacts } from '@/components/angebote/offer-header-facts';
import { OfferKiButton } from '@/components/angebote/offer-ki-button';
import { StartOfferRevisionButton } from '@/components/angebote/offer-revision-start';
import { OfferRevisions } from '@/components/angebote/offer-revisions';
import { OfferSendActions } from '@/components/angebote/offer-sending';
import { OfferUnsavedProvider } from '@/components/angebote/offer-unsaved';
import { OfferStatusBadge } from '@/components/angebote/offers-list';
import { OfferDetailSkeleton } from '@/components/angebote/offers-skeleton';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { RouteRedirect } from '@/components/shared/route-redirect';
import { SubpageHeader } from '@/components/shared/subpage-header';
import { readLatestAiDraftVersion } from '@/lib/ai/drafts';
import { isAiReleasedFor } from '@/lib/ai/release-gate';
import { logError } from '@/lib/logging';
import { getManagerAssigneeOptions } from '@/lib/members/profile-name';
import type { RevisionContent } from '@/lib/offers/accepted-scope';
import { offerAiDraftNote, type OfferAiDraftNote } from '@/lib/offers/ai-draft';
import { readRevisionContent } from '@/lib/offers/decision-reads';
import { readOfferWithRevisions } from '@/lib/offers/reads';
import type { OfferRevision, OfferWithCosts } from '@/lib/offers/types';
import { readOfferExtra, readOfferWork } from '@/lib/orders/reads';
import type { OfferExtra, OfferWork } from '@/lib/orders/types';
import { resolvePageMembership } from '@/lib/org/page-context';
import { isManagerRole } from '@/lib/roles';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';

/**
 * The version WerkFlow KI's latest draft of the offer wrote, read beside the
 * offer so the page waits for no extra round trip; `failed` while it cannot be read.
 */
function readOfferDraftVersion(organizationId: string, offerId: string): Promise<number | null | 'failed'> {
  return readLatestAiDraftVersion(organizationId, 'offer', offerId).catch((error: unknown) => {
    logError('angebot.ai_draft_read_failed', error);
    return 'failed' as const;
  });
}

/**
 * „KI-Entwurf“ of a draft's content: its note, null when none shows, `failed`
 * while it cannot be read. A draft saved between the two reads shows on the
 * Realtime refresh it causes.
 */
async function offerAiDraft(
  offer: OfferWithCosts,
  draftVersion: Promise<number | null | 'failed'>,
): Promise<OfferAiDraftNote | null | 'failed'> {
  if (offer.status !== 'entwurf') return null;
  const version = await draftVersion;
  return version === 'failed' ? version : offerAiDraftNote(offer, version);
}

/** „Mit KI erstellen“ drafts into a draft's content, in an organization WerkFlow released it to. */
function offerKiButton(organizationId: string, userId: string, offer: OfferWithCosts): React.ReactNode {
  if (offer.status !== 'entwurf' || !isAiReleasedFor(organizationId)) return null;
  return (
    <OfferKiButton
      organizationId={organizationId}
      userId={userId}
      offerId={offer.id}
      contentVersion={offer.contentVersion}
    />
  );
}

/** One offer on its own route, so two offers open in two tabs. */
export default async function OfferPage({ params }: { params: Promise<{ offerId: string }> }) {
  const { user, membership } = await resolvePageMembership();
  if (!membership || !isManagerRole(membership.role)) redirect('/dashboard');
  const offerId = uuidSchema.safeParse((await params).offerId);
  const draftVersion = offerId.success ? readOfferDraftVersion(membership.orgId, offerId.data) : null;
  // The offer and its sent revisions come from one snapshot.
  const page = !offerId.success
    ? null
    : await readOfferWithRevisions(membership.orgId, offerId.data).catch((error: unknown) => {
        logError('angebot.read_failed', error);
        return 'failed' as const;
      });
  if (page === 'failed') {
    return (
      <RegionLoadError title="Das Angebot konnte nicht geladen werden">
        Das Angebot ist gerade nicht erreichbar. Versuche es in einem Moment erneut.
      </RegionLoadError>
    );
  }
  // No offer id, another organization's offer, or one that is gone: back to the list.
  if (!page) {
    return (
      <RouteRedirect href="/angebote">
        <OfferDetailSkeleton />
      </RouteRedirect>
    );
  }
  const { offer, revisions, decisions } = page;
  // Only a draft's header changes; its picker offers the office's members as responsible.
  const owners =
    offer.status === 'entwurf'
      ? await getManagerAssigneeOptions(createSupabaseAdminClient(), membership.orgId)
      : null;
  // A sent offer, or the draft of its next revision, awaits the customer's decision on the newest
  // sent revision, whose frozen content the Annahme offers options from.
  const [newest] = revisions;
  const [awaited, work, extra, aiDraft] = await Promise.all([
    newest && (offer.status === 'gesendet' || offer.status === 'entwurf')
      ? readRevisionContent(membership.orgId, offer.id, newest.revision).catch((error: unknown) => {
          logError('angebot.revision_read_failed', error);
          return 'failed' as const;
        })
      : null,
    // An accepted offer either became work or offers „In Arbeit übernehmen“.
    offer.status === 'angenommen'
      ? readOfferWork(membership.orgId, offer.id).catch((error: unknown) => {
          logError('angebot.order_read_failed', error);
          return 'failed' as const;
        })
      : null,
    // A Nachtragsangebot names its Nachtrag and changes its order instead of becoming work.
    readOfferExtra(membership.orgId, offer.id).catch((error: unknown) => {
      logError('angebot.extra_read_failed', error);
      return 'failed' as const;
    }),
    draftVersion && offerAiDraft(offer, draftVersion),
  ]);

  return (
    <OfferUnsavedProvider>
      <div className="space-y-6">
        <OfferPageHeader
          offer={offer}
          owners={owners}
          revisions={revisions}
          content={awaited === 'failed' ? null : awaited}
          work={work}
          extra={extra}
          kiButton={offerKiButton(membership.orgId, user.id, offer)}
        />
        <OfferReadFailures
          revision={awaited === 'failed'}
          work={work === 'failed'}
          owners={owners !== null && !owners.success}
          extra={extra === 'failed'}
          aiDraft={aiDraft === 'failed'}
        />
        {extra && extra !== 'failed' && <OfferExtraNote extra={extra} />}
        <OfferHeaderFacts offer={offer} />
        <OfferDecision decisions={decisions} work={work === 'failed' ? null : work} />
        <OfferRevisions offerId={offer.id} revisions={revisions} editing={offer.status === 'entwurf'} />
        {aiDraft && aiDraft !== 'failed' && <OfferAiDraftLabel note={aiDraft} />}
        {/* Only a draft's content changes; a sent offer is edited as the draft of its next revision. */}
        {offer.status === 'entwurf' && <OfferContentEditor key={offer.id} offer={offer} />}
      </div>
    </OfferUnsavedProvider>
  );
}

/** The regions of the page whose read failed, each with what waits for it. */
function OfferReadFailures(failed: {
  revision: boolean;
  work: boolean;
  owners: boolean;
  extra: boolean;
  aiDraft: boolean;
}) {
  return (
    <>
      {failed.revision && (
        <RegionLoadError title="Annahme erfassen ist gerade nicht möglich">
          Die gesendete Revision konnte nicht geladen werden. Versuche es in einem Moment erneut.
        </RegionLoadError>
      )}
      {failed.work && (
        <RegionLoadError title="In Arbeit übernehmen ist gerade nicht möglich">
          Ob aus dem Angebot schon Arbeit entstanden ist, konnte nicht geladen werden. Versuche es in einem
          Moment erneut.
        </RegionLoadError>
      )}
      {failed.owners && (
        // The offer stays on screen; only its editing waits for the office's members.
        <RegionLoadError title="Bearbeiten ist gerade nicht möglich">
          Die Personen des Büros konnten nicht geladen werden. Versuche es in einem Moment erneut.
        </RegionLoadError>
      )}
      {failed.extra && (
        <RegionLoadError title="Der Nachtrag ist gerade nicht erreichbar">
          Ob das Angebot ein Nachtragsangebot ist, konnte nicht geladen werden. Versuche es in einem Moment
          erneut.
        </RegionLoadError>
      )}
      {failed.aiDraft && (
        <RegionLoadError title="Ob das Angebot ein KI-Entwurf ist, ist gerade unklar">
          Prüf Titel, Positionen und Preise, bevor du sendest, und versuche es in einem Moment erneut.
        </RegionLoadError>
      )}
    </>
  );
}

/** The way back, the title, the number with the revision the page shows and the actions of the offer's state. */
function OfferPageHeader({
  offer,
  owners,
  revisions,
  content,
  work,
  extra,
  kiButton,
}: {
  offer: OfferWithCosts;
  owners: Awaited<ReturnType<typeof getManagerAssigneeOptions>> | null;
  revisions: OfferRevision[];
  /** The newest sent revision's content while the customer's decision is open; null while it cannot be read. */
  content: RevisionContent | null;
  /** The work an accepted offer became; `failed` while that cannot be read, so neither step is offered. */
  work: OfferWork | 'failed' | null;
  /** The Nachtrag a Nachtragsangebot prices; `failed` while that cannot be read, so neither step is offered. */
  extra: OfferExtra | 'failed' | null;
  /** „Mit KI erstellen“, for a draft in a released organization. */
  kiButton: React.ReactNode;
}) {
  // The newest sent revision; a draft is the one after it.
  const sentRevision = revisions[0]?.revision ?? 0;
  const shownRevision = offer.status === 'entwurf' ? sentRevision + 1 : sentRevision;
  return (
    <div className="space-y-2">
      <Link
        href="/angebote"
        className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <ArrowLeft className="size-4" />
        Alle Angebote
      </Link>
      <SubpageHeader
        // A title or customer name can hold a word wider than a phone.
        title={<span className="wrap-anywhere">{offer.title}</span>}
        description={
          <span className="wrap-anywhere">
            {`${offer.offerNumber}${shownRevision ? `, Revision ${shownRevision}` : ''} · für ${offer.client.name}`}
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <OfferStatusBadge status={offer.status} validUntil={offer.validUntil} />
            {kiButton}
            {owners?.success && <EditOfferHeaderButton offer={offer} owners={owners.options} />}
            {/* Each stays mounted past its change, so an open dialog settles and confirms before it closes. */}
            <OfferSendActions offer={offer} sendable={offer.status === 'entwurf'} />
            {sentRevision > 0 && (
              <StartOfferRevisionButton
                offer={offer}
                sentRevision={sentRevision}
                startable={offer.status === 'gesendet'}
              />
            )}
            {revisions[0] && <AcceptOfferButton offer={offer} revision={revisions[0]} content={content} />}
            {sentRevision > 0 && (offer.status === 'gesendet' || offer.status === 'entwurf') && (
              <>
                <OfferReasonButton offer={offer} step="abgelehnt" />
                <OfferReasonButton offer={offer} step="zurueckgezogen" />
              </>
            )}
            {/* Once work exists from the Annahme it stands; until then it can become work or be withdrawn.
                A Nachtragsangebot's Annahme changed its order already. */}
            {offer.status === 'angenommen' && work !== 'failed' && extra === null && (
              <ConvertOfferButton offer={offer} converted={work !== null} />
            )}
            {offer.status === 'angenommen' && work === null && extra === null && (
              <OfferReasonButton offer={offer} step="annahme" />
            )}
          </div>
        }
      />
    </div>
  );
}
