import { Suspense } from 'react';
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
import { OfferDetailFrame } from '@/components/angebote/offer-detail-frame';
import {
  OfferActionsSkeleton,
  OfferDetailSkeleton,
  OfferPositionsSkeleton,
} from '@/components/angebote/offers-skeleton';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { RouteRedirect } from '@/components/shared/route-redirect';
import { readLatestAiDraftVersion } from '@/lib/ai/drafts';
import { isAiReleasedFor } from '@/lib/ai/release-gate';
import { logError } from '@/lib/logging';
import { getManagerAssigneeOptions } from '@/lib/members/profile-name';
import { offerAiDraftNote, type OfferAiDraftNote } from '@/lib/offers/ai-draft';
import { readSentRevision } from '@/lib/offers/decision-reads';
import { readOfferWithRevisions } from '@/lib/offers/reads';
import type { OfferRevision, OfferWithCosts } from '@/lib/offers/types';
import { readOfferExtra, readOfferWork } from '@/lib/orders/reads';
import { resolvePageMembership } from '@/lib/org/page-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';

/**
 * „KI-Entwurf“ of a draft's content: its note, null when none shows, `failed`
 * while it cannot be read. It is the latest draft at or below the version the
 * page shows, read in the wave that always follows the offer: a draft commits
 * its content and its version together, so one committed after the offer read
 * never labels, or hides the label of, the content shown.
 */
async function readOfferAiDraft(
  organizationId: string,
  offer: OfferWithCosts,
): Promise<OfferAiDraftNote | null | 'failed'> {
  if (offer.status !== 'entwurf') return null;
  try {
    return offerAiDraftNote(
      offer,
      await readLatestAiDraftVersion(organizationId, 'offer', offer.id, offer.contentVersion),
    );
  } catch (error) {
    logError('angebot.ai_draft_read_failed', error);
    return 'failed';
  }
}

/** „Mit KI erstellen“ drafts into a draft's content, in an organization WerkFlow released it to. */
function offerKiButton(
  organizationId: string,
  userId: string,
  role: 'admin' | 'buero',
  offer: OfferWithCosts,
): React.ReactNode {
  if (offer.status !== 'entwurf' || !isAiReleasedFor(organizationId)) return null;
  return (
    <OfferKiButton
      organizationId={organizationId}
      userId={userId}
      role={role}
      offerId={offer.id}
      contentVersion={offer.contentVersion}
    />
  );
}

/** One offer on its own route, so two offers open in two tabs. */
export default async function OfferPage({ params }: { params: Promise<{ offerId: string }> }) {
  const { user, membership } = await resolvePageMembership();
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');
  const offerId = uuidSchema.safeParse((await params).offerId);
  // The offer and its sent revisions come from one snapshot.
  const page = !offerId.success
    ? null
    : await readOfferWithRevisions(membership.orgId, offerId.data).catch((error: unknown) => {
        logError('angebot.read_failed', error);
        return 'failed' as const;
      });
  if (page === 'failed') {
    return (
      <OfferDetailFrame>
        <RegionLoadError title="Das Angebot konnte nicht geladen werden" />
      </OfferDetailFrame>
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
  const [newest] = revisions;
  const draft = offer.status === 'entwurf';
  const kiButton = offerKiButton(membership.orgId, user.id, membership.role, offer);
  const regions = readOfferRegions(membership.orgId, offer, newest);
  const work =
    offer.status === 'angenommen' ? regions.then(({ work }) => (work === 'failed' ? null : work)) : null;
  const decision = <OfferDecision decisions={decisions} work={work} />;
  return (
    <OfferUnsavedProvider>
      <OfferDetailFrame offer={offer} sentRevision={newest?.revision ?? 0}>
        <Suspense
          fallback={<OfferActionsSkeleton status={offer.status} revised={!!newest} ki={!!kiButton} />}
        >
          <OfferControls regions={regions} offer={offer} newest={newest} kiButton={kiButton} />
        </Suspense>
        <OfferHeaderFacts offer={offer} />
        {draft ? <Suspense fallback={null}>{regions.then(() => decision)}</Suspense> : decision}
        <OfferRevisions offerId={offer.id} revisions={revisions} editing={draft} />
        {draft && (
          <Suspense fallback={<OfferPositionsSkeleton sections={offer.sections} />}>
            {regions.then(({ aiDraft }) => (
              <>
                {aiDraft && aiDraft !== 'failed' && <OfferAiDraftLabel note={aiDraft} />}
                <OfferContentEditor key={offer.id} offer={offer} />
              </>
            ))}
          </Suspense>
        )}
      </OfferDetailFrame>
    </OfferUnsavedProvider>
  );
}

/** The second wave depends on the snapshot. Its reads never hold back the identity, facts or history. */
async function readOfferRegions(
  organizationId: string,
  offer: OfferWithCosts,
  newest: OfferRevision | undefined,
) {
  // Only a draft's header changes; its picker offers the office's members as responsible.
  const owners =
    offer.status === 'entwurf'
      ? await getManagerAssigneeOptions(createSupabaseAdminClient(), organizationId)
      : null;
  // A sent offer, or the draft of its next revision, awaits the customer's decision on the newest
  // sent revision, whose frozen content and tiers the Annahme offers options and tiers from.
  const [awaited, work, extra, aiDraft] = await Promise.all([
    newest && (offer.status === 'gesendet' || offer.status === 'entwurf')
      ? readSentRevision(organizationId, offer.id, newest.revision).catch((error: unknown) => {
          logError('angebot.revision_read_failed', error);
          return 'failed' as const;
        })
      : null,
    // An accepted offer either became work or offers „In Arbeit übernehmen“.
    offer.status === 'angenommen'
      ? readOfferWork(organizationId, offer.id).catch((error: unknown) => {
          logError('angebot.order_read_failed', error);
          return 'failed' as const;
        })
      : null,
    // A Nachtragsangebot names its Nachtrag and changes its order instead of becoming work.
    readOfferExtra(organizationId, offer.id).catch((error: unknown) => {
      logError('angebot.extra_read_failed', error);
      return 'failed' as const;
    }),
    readOfferAiDraft(organizationId, offer),
  ]);

  const sent = awaited && awaited !== 'failed' ? { ...awaited, organizationId } : null;
  return { owners, sent, revisionFailed: awaited === 'failed', work, extra, aiDraft };
}

async function OfferControls({
  regions,
  offer,
  newest,
  kiButton,
}: {
  regions: ReturnType<typeof readOfferRegions>;
  offer: OfferWithCosts;
  newest: OfferRevision | undefined;
  kiButton: React.ReactNode;
}) {
  const { owners, sent, revisionFailed, work, extra, aiDraft } = await regions;
  const sentRevision = newest?.revision ?? 0;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 empty:hidden">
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
        {newest && <AcceptOfferButton offer={offer} revision={newest} sent={sent} />}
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
      <OfferReadFailures
        revision={revisionFailed}
        work={work === 'failed'}
        owners={owners !== null && !owners.success}
        extra={extra === 'failed'}
        aiDraft={aiDraft === 'failed'}
      />
      {extra && extra !== 'failed' && <OfferExtraNote extra={extra} />}
    </>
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
          Die gesendete Revision konnte nicht geladen werden.
        </RegionLoadError>
      )}
      {failed.work && (
        <RegionLoadError title="In Arbeit übernehmen ist gerade nicht möglich">
          Ob aus dem Angebot schon Arbeit entstanden ist, konnte nicht geladen werden.
        </RegionLoadError>
      )}
      {failed.owners && (
        // The offer stays on screen; only its editing waits for the office's members.
        <RegionLoadError title="Bearbeiten ist gerade nicht möglich">
          Die Personen des Büros konnten nicht geladen werden.
        </RegionLoadError>
      )}
      {failed.extra && (
        <RegionLoadError title="Der Nachtrag ist gerade nicht erreichbar">
          Ob das Angebot ein Nachtragsangebot ist, konnte nicht geladen werden.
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
