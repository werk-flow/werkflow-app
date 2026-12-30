import { OfferDetailFrame } from '@/components/angebote/offer-detail-frame';
import { FormPair } from '@/components/shared/form-pair';
import { AREA_COLUMN } from '@/components/shared/page-shell';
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
    <div className="flex shrink-0 items-center gap-1">
      <IconButtonSkeleton />
      <IconButtonSkeleton />
      <IconButtonSkeleton />
    </div>
  );
}

const FIELDS = 'grid min-w-0 grid-cols-1 gap-4 md:gap-4.5';
const CONTROL = 'h-11 md:h-9';

function offerFieldPlaceholder(label: string) {
  return (
    <div className="grid min-w-0 grid-cols-1 self-start gap-1.5">
      <Skeleton className="w-fit max-w-full text-action leading-normal font-medium">
        <span className="invisible">{label}</span>
      </Skeleton>
      <Skeleton className={CONTROL} />
    </div>
  );
}

function offerPositionPlaceholder(description: string) {
  return (
    <li className="grid min-w-0 grid-cols-1 gap-4 py-4 first:pt-0 last:pb-0 md:gap-4.5">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-5 w-8" />
          {orderButtons()}
        </div>
        <Skeleton className="h-5 w-24" />
      </div>
      <FormPair>
        {offerFieldPlaceholder('Bezeichnung')}
        <div className="min-w-0 space-y-2">
          <div className="grid gap-1.5">
            <Skeleton className="w-24 text-action leading-normal">&nbsp;</Skeleton>
            <Skeleton className="min-h-22 border border-transparent px-2.5 py-2 text-base leading-snug md:min-h-18.5 md:text-action">
              <span className="invisible">{description}</span>
            </Skeleton>
          </div>
          <Skeleton className="h-11 max-w-full sm:w-80 md:h-9" />
        </div>
      </FormPair>
      {offerFieldPlaceholder('Positionsart')}
      <div className="grid min-w-0 grid-cols-1 gap-4 wrap-anywhere hyphens-auto sm:gap-x-6 lg:grid-cols-5 lg:gap-y-4.5">
        {offerFieldPlaceholder('Menge')}
        {offerFieldPlaceholder('Einheit')}
        {offerFieldPlaceholder('Einzelpreis netto')}
        {offerFieldPlaceholder('MwSt.')}
        <div className="self-start lg:mt-8">
          <Skeleton className="ml-auto h-5 w-20" />
        </div>
        <div className="grid grid-cols-1 gap-y-4 lg:col-span-full lg:grid-cols-subgrid lg:gap-y-1.5">
          {offerFieldPlaceholder('Kosten netto')}
          {offerFieldPlaceholder('Aufschlag %')}
          <Skeleton className="ml-auto w-fit text-sm lg:col-span-3 lg:self-center">
            <span className="invisible">Kosten und Marge der dargestellten Position</span>
          </Skeleton>
        </div>
      </div>
    </li>
  );
}

function offerSectionFooterPlaceholder() {
  return (
    <div className={FIELDS}>
      <div className="flex min-w-0 flex-wrap items-start gap-2">
        {['Position', 'Text', 'Nachlass oder Zuschlag'].map((label) => (
          <ButtonSkeleton key={label} size="sm" variant="outline">
            <svg />
            {label}
          </ButtonSkeleton>
        ))}
      </div>
      <FormPair>
        <Skeleton className={CONTROL} />
        <Skeleton className={CONTROL} />
      </FormPair>
      <Skeleton className={CONTROL} />
      <div>
        <Skeleton className="ml-auto h-5 w-40" />
      </div>
    </div>
  );
}

function offerFigurePlaceholder() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-5 w-40" />
      <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="flex min-w-0 justify-between gap-2 sm:block">
            <Skeleton className="h-5 w-20 sm:ml-auto" />
            <Skeleton className="h-5 w-16 sm:ml-auto" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** One title and two priced positions while the saved draft's provenance is still being read. */
export function OfferPositionsSkeleton() {
  return (
    <div role="status" aria-label="Positionen werden geladen" style={AREA_COLUMN}>
      <div>
        <Skeleton className="mb-3.5 h-5 w-40" />
        <ol>
          <li className={FIELDS}>
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">{offerFieldPlaceholder('Titel 1')}</div>
              {orderButtons()}
            </div>
            <ol className="divide-y">
              {offerPositionPlaceholder(
                'Altgerät abholen und fachgerecht entsorgen. Entsorgungsnachweis aushändigen.',
              )}
              {offerPositionPlaceholder('')}
            </ol>
            {offerSectionFooterPlaceholder()}
          </li>
        </ol>
        <ButtonSkeleton variant="outline" className="mt-4">
          <svg />
          Titel hinzufügen
        </ButtonSkeleton>
      </div>
      <div className="ml-auto w-full max-w-sm space-y-1 not-first:mt-7.5">
        <Skeleton className="h-5" />
        <Skeleton className="h-5" />
        <div className="border-t pt-1">
          <Skeleton className="h-5" />
        </div>
      </div>
      <div className="not-first:mt-7.5">
        <Skeleton className="mb-3.5 h-5 w-24" />
        <div className={FIELDS}>
          <Skeleton className="w-fit text-sm">
            <span className="invisible">Nur für das Büro. Das Angebot zeigt keine Kosten.</span>
          </Skeleton>
          {offerFigurePlaceholder()}
          <div className="border-t pt-3">{offerFigurePlaceholder()}</div>
        </div>
      </div>
      <div className="mt-7 flex justify-end border-t pt-4">
        <ButtonSkeleton size="form-submit">
          <svg />
          Speichern
        </ButtonSkeleton>
      </div>
    </div>
  );
}
