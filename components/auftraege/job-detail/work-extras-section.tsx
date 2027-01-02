'use client';

import { useState } from 'react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { TextLink } from '@/components/ui/text-link';
import { useHydrated } from '@/hooks/use-hydrated';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import { OFFER_STATUS_LABELS } from '@/lib/offers/types';
import {
  agreedTimeAndMaterial,
  newExtraOffer,
  offeredNow,
  EXTRA_AUTHORIZATION_CHANNEL_LABELS,
  EXTRA_DECISION_LABELS,
  EXTRA_EVENT_LABELS,
  EXTRA_LEAD_STATE_LABELS,
  EXTRA_PRICE_BASIS_LABELS,
  EXTRA_PRICE_STATUS_LABELS,
  type ExtraOfferWork,
  type OfficeOrderExtra,
  type WorkExtras,
} from '@/lib/orders/extra-types';
import type { WorkLeadTarget } from '@/lib/projects/work-lead-types';
import { formatBerlin, formatGermanDate } from '@/lib/utils';
import { ExtraOfferButton } from './extra-offer-button';
import type { OrderExtraDialogStep } from './order-extra-dialog';

// Only the office takes these steps (`lab.field.cold-start`).
const lazyOrderExtraDialog = lazyDialog(() =>
  import('./order-extra-dialog').then((mod) => mod.OrderExtraDialog),
);

/**
 * „Nachträge“ of a job or project for Admin and Büro: each Regie- oder
 * Änderungsnachweis the field reported on work with an order or a Festpreis, what the customer
 * said on site, the lead's review, the price and the office's decision, with
 * the steps to take, its Nachtragsangebote and the history. Shown beside the Auftragsumfang.
 * A Nachtragsangebot is offered once the work has a baseline and a customer (`offerWork`).
 */
export function WorkExtrasSection({
  extras: read,
  offerWork,
}: {
  extras: WorkExtras | 'failed';
  offerWork: ExtraOfferWork;
}) {
  const hydrated = useHydrated();
  const [open, setOpen] = useState<{ extra: OfficeOrderExtra; step: OrderExtraDialogStep } | null>(null);
  if (read === 'failed') {
    return <RegionLoadError title="Die Nachträge konnten nicht geladen werden" />;
  }
  const extras = read.items;
  return (
    <section aria-labelledby="work-extras-title" className="space-y-3">
      {hydrated && <ExtrasLiveRefresh work={read.work} />}
      <SectionTitle as="h2" id="work-extras-title" className="text-foreground">
        Nachträge
      </SectionTitle>
      {extras.length === 0 ? (
        <EmptyState
          size="compact"
          title="Noch keine Nachträge"
          reason="Vor Ort hat niemand einen Regie- oder Änderungsnachweis eingereicht."
          nextStep="Ein eingereichter Nachweis erscheint hier zur Prüfung."
        />
      ) : (
        extras.map((extra) => (
          <article
            key={extra.id}
            aria-label={extra.title}
            className="space-y-3 border-b pb-3 text-sm last:border-b-0"
          >
            {extraHeading(extra)}
            <ExtraFacts extra={extra} />
            <div className="flex flex-wrap gap-2">
              {(['price', 'time_and_material', 'released', 'disputed', 'declined'] as const)
                // Rates „nach Aufwand“ are an order's Auftraggeber's: work on a Festpreis agrees none.
                .filter((step) => stepOffered(extra, step) && (step !== 'time_and_material' || read.ordered))
                .map((step) => (
                  <Button
                    key={step}
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!hydrated}
                    onClick={() => setOpen({ extra, step })}
                    onPointerEnter={lazyOrderExtraDialog.preload}
                    onFocus={lazyOrderExtraDialog.preload}
                  >
                    {STEP_LABELS[step]}
                  </Button>
                ))}
              <NewExtraOffer extra={extra} offerWork={offerWork} disabled={!hydrated} />
            </div>
            <ExtraOffers extra={extra} />
            <ExtraHistory extra={extra} />
          </article>
        ))
      )}
      {open && (
        <lazyOrderExtraDialog.Dialog
          open
          onOpenChange={(next) => !next && setOpen(null)}
          extra={open.extra}
          extras={extras}
          step={open.step}
        />
      )}
    </section>
  );
}

/** A Nachweis's submission, its lead's review and another session's step each touch the Nachweis. */
function ExtrasLiveRefresh({ work }: { work: WorkLeadTarget }) {
  const column = work.targetType === 'job' ? 'job_id' : 'project_id';
  useRealtimeRouterRefresh({
    tables: ['work_artifacts'],
    // Only this work's Nachweise; a removal names no work and refreshes.
    eventFilter: (event) => !event.new || event.new[column] === work.targetId,
  });
  return null;
}

const STEP_LABELS: Readonly<Record<OrderExtraDialogStep, string>> = {
  price: 'Preis erfassen',
  time_and_material: 'Nach Aufwand vereinbaren',
  released: 'Freigeben',
  disputed: 'Als strittig markieren',
  declined: 'Ablehnen',
};

/** The steps that change something: the server refuses one that does not (`order_extra_unchanged`). */
function stepOffered(extra: OfficeOrderExtra, step: OrderExtraDialogStep): boolean {
  // A Nachtrag whose Nachweis was withdrawn or voided waits for a new submission.
  if (extra.leadState === 'withdrawn') return false;
  if (step === 'released') return extra.decision !== 'released';
  if (step === 'declined') return extra.decision !== 'declined';
  if (step === 'disputed') return extra.priceStatus !== 'disputed';
  if (step === 'time_and_material') {
    return extra.decision !== 'declined' && !agreedTimeAndMaterial(extra) && !offeredNow(extra);
  }
  return true;
}

/**
 * „Nachtragsangebot erstellen“ once its pre-check passes, else why not.
 * UI to redo in the overhaul.
 */
function NewExtraOffer({
  extra,
  offerWork,
  disabled,
}: {
  extra: OfficeOrderExtra;
  offerWork: ExtraOfferWork;
  disabled: boolean;
}) {
  const state = newExtraOffer(extra, offerWork);
  if (state === 'ready') return <ExtraOfferButton extra={extra} disabled={disabled} />;
  if (state === 'none') return null;
  return (
    <p className="basis-full text-muted-foreground">
      {state === 'no_customer'
        ? 'Die Arbeit hat noch keinen Kunden. Für ein Nachtragsangebot lege zuerst einen Kunden fest.'
        : 'Ohne Auftrag oder Festpreis gibt es kein Nachtragsangebot.'}
    </p>
  );
}

/** The Nachtrag's Nachtragsangebote, each linked to its page with its state. */
function ExtraOffers({ extra }: { extra: OfficeOrderExtra }) {
  // Hidden while empty: the Nachtrag's own row offers the next step.
  if (extra.offers.length === 0) return null;
  return (
    <ul className="space-y-1">
      {extra.offers.map((offer) => (
        <li key={offer.offerId} className="wrap-anywhere">
          {'Nachtragsangebot '}
          <TextLink href={`/angebote/${offer.offerId}`}>{offer.offerNumber}</TextLink>
          {` · ${OFFER_STATUS_LABELS[offer.status]}`}
          {!offer.current && ' · zu einer früheren Fassung des Nachweises'}
        </li>
      ))}
    </ul>
  );
}

function ExtraFacts({ extra }: { extra: OfficeOrderExtra }) {
  const answered = extra.authorizationState === 'authorized' || extra.authorizationState === 'rejected';
  const answer = [
    extra.authorizationState === 'authorized' ? 'Zugesagt' : 'Abgelehnt',
    extra.authorizedBy && `von ${extra.authorizedBy}`,
    extra.authorizationChannel &&
      EXTRA_AUTHORIZATION_CHANNEL_LABELS[extra.authorizationChannel].toLowerCase(),
    extra.authorizedOn && `am ${formatGermanDate(extra.authorizedOn)}`,
  ]
    .filter(Boolean)
    .join(' ');
  const facts: [string, string | null][] = [
    ['Gewünscht von', extra.requestedBy],
    ['Was', extra.changeDescription],
    ['Kunde', answered ? answer : extra.authorizationState === 'requested' ? 'Angefragt' : 'Nicht angefragt'],
    ['Abrechnung', extra.priceBasis ? EXTRA_PRICE_BASIS_LABELS[extra.priceBasis] : 'Noch offen'],
    ['Betrag netto', extra.amountCents === null ? null : formatScreenEuroCents(extra.amountCents)],
    ['Vereinbart', agreedTimeAndMaterial(extra) ? 'Nach Aufwand, Sätze im Auftragsumfang' : null],
    ['Terminauswirkung', extra.scheduleImpact],
    ['Nachweis', `Version ${extra.revisionNumber}`],
  ];
  return (
    <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
      {facts
        .filter((fact): fact is [string, string] => Boolean(fact[1]))
        .map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="whitespace-pre-line wrap-anywhere">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

function ExtraHistory({ extra }: { extra: OfficeOrderExtra }) {
  return (
    <FormDisclosure label={`Verlauf (${extra.events.length})`}>
      <ul className="divide-y">
        {extra.events.toReversed().map((event) => (
          <li key={event.id} className="space-y-0.5 py-3 wrap-anywhere">
            <p className="font-medium">
              {EXTRA_EVENT_LABELS[event.type]}
              {(event.type === 'priced' || event.type === 'agreed') && event.amountCents !== null
                ? ` · ${formatScreenEuroCents(event.amountCents)}`
                : ''}
            </p>
            <p className="text-xs text-muted-foreground">
              {[
                formatBerlin(event.createdAt, 'dateTime'),
                event.actorName,
                `Nachweis Version ${event.revisionNumber}`,
                event.reason,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </li>
        ))}
      </ul>
    </FormDisclosure>
  );
}

function extraHeading(extra: OfficeOrderExtra) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="min-w-0 font-medium wrap-anywhere">{extra.title}</p>
      <StatusPill domain="extraPrice" state={extra.priceStatus}>
        {EXTRA_PRICE_STATUS_LABELS[extra.priceStatus]}
      </StatusPill>
      <StatusPill domain="extraDecision" state={extra.decision}>
        {EXTRA_DECISION_LABELS[extra.decision]}
      </StatusPill>
      <StatusPill domain="extraLead" state={extra.leadState}>
        {EXTRA_LEAD_STATE_LABELS[extra.leadState]}
      </StatusPill>
    </div>
  );
}
