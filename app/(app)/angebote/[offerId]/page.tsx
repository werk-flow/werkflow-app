import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';

import { KeptRecord, KeptRecordRegion } from '@/components/shared/kept-record';
import { OfferDraft } from '@/components/angebote/offer-draft';
import { OfferKi } from '@/components/angebote/offer-ki';
import { OfferRecord } from '@/components/angebote/offer-record';
import { OfferSteps } from '@/components/angebote/offer-steps';
import { OfferUnsavedProvider } from '@/components/angebote/offer-unsaved';
import { OFFERS_CRUMB } from '@/components/angebote/offers-crumb';
import { OfferDetailSkeleton } from '@/components/angebote/offers-skeleton';
import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { RouteRedirect } from '@/components/shared/route-redirect';
import { readLatestAiDraftVersion } from '@/lib/ai/drafts';
import { isAiReleasedFor } from '@/lib/ai/release-gate';
import { logError } from '@/lib/logging';
import { getManagerAssigneeOptions } from '@/lib/members/profile-name';
import { offerAiDraftNote, type OfferAiDraftNote } from '@/lib/offers/ai-draft';
import { phoneOfContact, readOfferPhone } from '@/lib/offers/contact-phone-read';
import { readSentRevision } from '@/lib/offers/decision-reads';
import { readOfferWithRevisions } from '@/lib/offers/reads';
import type { OfferWithCosts } from '@/lib/offers/types';
import { readOfferExtra, readOfferWork } from '@/lib/orders/reads';
import { offerExtraBlock } from '@/lib/orders/types';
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

/** A read of the page that fails on its own: the rest of the offer stays on screen. */
function orFailed<T>(read: Promise<T>, label: `angebot.${string}_failed`): Promise<T | 'failed'> {
  return read.catch((error: unknown) => {
    logError(label, error);
    return 'failed' as const;
  });
}

/**
 * The first wave: the offer with its sent revisions from one snapshot, and beside it what the offer's id
 * alone already finds.
 */
function readOfferById(organizationId: string, offerId: string) {
  return Promise.all([
    orFailed(readOfferWithRevisions(organizationId, offerId), 'angebot.read_failed'),
    // A Nachtragsangebot names its Nachtrag and changes its order instead of becoming work.
    orFailed(readOfferExtra(organizationId, offerId), 'angebot.extra_read_failed'),
    readOfferPhone(organizationId, offerId),
  ]);
}

/**
 * A sent offer, or the draft of its next revision, awaits the customer's decision on the newest sent
 * revision, whose frozen content and tiers the Annahme offers options and tiers from.
 */
async function readAwaitedRevision(
  organizationId: string,
  offer: OfferWithCosts,
  newest: number | undefined,
) {
  if (newest === undefined || (offer.status !== 'gesendet' && offer.status !== 'entwurf')) return null;
  const sent = await orFailed(
    readSentRevision(organizationId, offer.id, newest),
    'angebot.revision_read_failed',
  );
  return sent && sent !== 'failed' ? { ...sent, organizationId } : sent;
}

/** The page of a snapshot that could not be read, unless an earlier one is still on the screen. */
function failedOffer(offerId: string) {
  return (
    <KeptRecord recordId={offerId} failed>
      <RecordPageFrame
        variant="standard"
        back={OFFERS_CRUMB}
        fallback="Angebot"
        state={{ kind: 'failed', message: 'Das Angebot konnte nicht geladen werden' }}
      />
    </KeptRecord>
  );
}

/** One offer on its own route, so two offers open in two tabs. */
export default async function OfferPage({ params }: { params: Promise<{ offerId: string }> }) {
  const { user, membership } = await resolvePageMembership();
  if (!membership || !canDoOfficeWork(membership.role)) redirect('/dashboard');
  const { orgId, role } = membership;
  const param = uuidSchema.safeParse((await params).offerId);
  // No offer id, another organization's offer, or one that is gone: back to the list.
  const gone = (
    <RouteRedirect href="/angebote">
      <OfferDetailSkeleton />
    </RouteRedirect>
  );
  if (!param.success) return gone;
  // As the database writes it, so a failed refresh keeps the offer of an address in capitals.
  const offerId = param.data.toLowerCase();
  const [page, extra, phone] = await readOfferById(orgId, offerId);
  if (page === 'failed') return failedOffer(offerId);
  if (!page) return gone;
  const { offer, revisions, decisions } = page;
  const [newest] = revisions;
  // The second wave depends on the snapshot. Its reads never hold back the identity, facts or history.
  const sent = readAwaitedRevision(orgId, offer, newest?.revision);
  let content: ReactNode;
  if (offer.status === 'entwurf') {
    // „Mit KI erstellen“ drafts into a draft's content, in an organization WerkFlow released it to.
    const kiStart = isAiReleasedFor(orgId);
    content = (
      <OfferDraft
        offer={offer}
        revisions={revisions}
        decisions={decisions}
        extra={extra}
        sent={sent}
        // Only a draft's header changes; its picker offers the office's members as responsible.
        owners={getManagerAssigneeOptions(createSupabaseAdminClient(), orgId)}
        aiDraft={readOfferAiDraft(orgId, offer)}
        kiStart={kiStart}
      />
    );
    if (kiStart) {
      const { id, contentVersion, sections } = offer;
      content = (
        <OfferKi
          organizationId={orgId}
          userId={user.id}
          role={role}
          offer={{ id, contentVersion, empty: sections.length === 0 }}
        >
          {content}
        </OfferKi>
      );
    }
  } else {
    // An accepted offer either became work or offers „In Arbeit übernehmen“. The snapshot comes first: work
    // read before it could miss the conversion the snapshot already follows, and offer it again.
    const work =
      offer.status === 'angenommen'
        ? await orFailed(readOfferWork(orgId, offer.id), 'angebot.order_read_failed')
        : null;
    content = (
      <KeptRecordRegion>
        <OfferRecord
          offer={offer}
          revisions={revisions}
          decisions={decisions}
          extra={extra}
          sent={sent}
          work={work}
          phone={phoneOfContact(phone, offer.contact)}
        />
      </KeptRecordRegion>
    );
  }
  return (
    <KeptRecord recordId={offer.id} failed={false}>
      <OfferUnsavedProvider>
        {/* The offer's dialogs outlast the change of status that swaps the draft for the record. */}
        <OfferSteps offer={offer} newest={newest} extraBlock={offerExtraBlock(extra)}>
          {content}
        </OfferSteps>
      </OfferUnsavedProvider>
    </KeptRecord>
  );
}
