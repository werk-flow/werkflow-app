import { OfferDetailFrame } from '@/components/angebote/offer-detail-frame';
import { FormPair } from '@/components/shared/form-pair';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { AI_SUBJECT_TASKS } from '@/lib/ai/subject';
import type { OfferStatus } from '@/lib/offers/types';

/** Until the snapshot arrives only the identity is common to every status. */
export function OfferDetailSkeleton() {
  return <OfferDetailFrame />;
}

export function OfferActionsSkeleton({
  status,
  revised,
  ki,
}: {
  status: OfferStatus;
  revised: boolean;
  ki: boolean;
}) {
  const draft = status === 'entwurf';
  const sent = status === 'gesendet' && revised;

  return (
    <div role="status" aria-label="Angebot wird geladen" className="flex flex-wrap items-center gap-2">
      {ki && (
        <ButtonSkeleton variant="outline">
          <svg />
          {AI_SUBJECT_TASKS.angebot.button}
        </ButtonSkeleton>
      )}
      {(draft || sent) && (
        <ButtonSkeleton size="sm" variant="outline">
          <svg />
          Bearbeiten
        </ButtonSkeleton>
      )}
      {draft && (
        <ButtonSkeleton variant="outline">
          <svg />
          Vorschau
        </ButtonSkeleton>
      )}
      {(sent || (draft && revised)) && (
        <>
          <ButtonSkeleton variant={draft ? 'outline' : 'default'}>
            <svg />
            Annahme erfassen
          </ButtonSkeleton>
          <ButtonSkeleton variant="outline">Ablehnung erfassen</ButtonSkeleton>
          <ButtonSkeleton variant="outline">Zurückziehen</ButtonSkeleton>
        </>
      )}
    </div>
  );
}

function orderButtons() {
  return (
    <div className="flex items-center gap-2">
      <IconButtonSkeleton />
      <IconButtonSkeleton />
      <IconButtonSkeleton />
    </div>
  );
}

function offerFieldPlaceholder() {
  return (
    <div className="grid min-w-0 gap-1.5">
      <Skeleton className="h-4 w-20 max-w-full" />
      <Skeleton className="h-11 md:h-9" />
    </div>
  );
}

function offerPositionPlaceholder() {
  return (
    <li className="grid min-w-0 grid-cols-1 gap-4 py-4 first:pt-0 last:pb-0 md:gap-4.5">
      <div className="flex items-center justify-between gap-2">
        <Skeleton className="h-4 w-20" />
        {orderButtons()}
      </div>
      <FormPair>
        {offerFieldPlaceholder()}
        <div className="space-y-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-16" />
          <Skeleton className="h-11 md:h-9" />
        </div>
      </FormPair>
      {offerFieldPlaceholder()}
      <div className="grid grid-cols-1 gap-4 sm:gap-x-6 lg:grid-cols-5 lg:gap-y-4.5">
        {offerFieldPlaceholder()}
        {offerFieldPlaceholder()}
        {offerFieldPlaceholder()}
        {offerFieldPlaceholder()}
        <Skeleton className="ml-auto h-5 w-20 lg:mt-8" />
        {offerFieldPlaceholder()}
        {offerFieldPlaceholder()}
        <Skeleton className="ml-auto h-5 w-32 lg:col-span-3" />
      </div>
    </li>
  );
}

/** One title and two positions while the saved draft's provenance is still being read. */
export function OfferPositionsSkeleton() {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">
      <Skeleton className="h-6 w-40" />
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">{offerFieldPlaceholder()}</div>
        {orderButtons()}
      </div>
      <ol className="divide-y">
        {offerPositionPlaceholder()}
        {offerPositionPlaceholder()}
      </ol>
      <Skeleton className="ml-auto h-24 w-full max-w-sm" />
      <div className="flex justify-end border-t pt-4">
        <ButtonSkeleton size="form-submit">
          <svg />
          Speichern
        </ButtonSkeleton>
      </div>
    </div>
  );
}
