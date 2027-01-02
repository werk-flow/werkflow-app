import { SectionTitle } from '@/components/shared/section-title';
import { OfferWorkLink } from '@/components/angebote/offer-work-link';
import { TextLink } from '@/components/ui/text-link';
import { Badge, StatusPill } from '@/components/ui/badge';
import { formatScreenEuroCents, formatQuantity } from '@/lib/document-rendering/format';
import type { AcceptedScopeSection, ScopeTotals } from '@/lib/offers/accepted-scope';
import { SKONTO_NONE_TICKED_LABEL, skontoTierText } from '@/lib/offers/skonto-tiers';
import { ACCEPTANCE_CHANNEL_LABELS, type OfferAcceptance, type OfferDecisions } from '@/lib/offers/types';
import type { OfferWork } from '@/lib/orders/types';
import { formatBerlin, formatGermanDate } from '@/lib/utils';

/** The offer's state says that the customer has not decided; the section shows once something is recorded. */
export function hasOfferDecision({ acceptances, closing }: OfferDecisions): boolean {
  return acceptances.length > 0 || closing !== null;
}

/**
 * „Entscheidung des Kunden“: the customer's decision on a sent offer: the standing Annahme with its
 * frozen Auftragsumfang, each withdrawn Annahme with its reason, or the
 * rejection or withdrawal of the offer. The screen states what the office
 * recorded; it claims no signature and no legal effect.
 */
export function OfferDecision({
  decisions,
  work,
}: {
  decisions: OfferDecisions;
  /** The work the Annahme became. */
  work: OfferWork | null;
}) {
  const standing = decisions.acceptances.find((acceptance) => !acceptance.withdrawal);
  const withdrawn = decisions.acceptances.filter((acceptance) => acceptance.withdrawal);
  const { closing } = decisions;
  return (
    <div className="space-y-4 text-sm">
      {closing && (
        <div className="space-y-1">
          <p className="font-medium">
            {closing.outcome === 'abgelehnt'
              ? `Ablehnung von Revision ${closing.revision} erfasst`
              : `Revision ${closing.revision} zurückgezogen`}
            {` am ${formatBerlin(closing.recordedAt, 'date')}`}
            {closing.recordedBy ? ` von ${closing.recordedBy}` : ''}
          </p>
          <p className="whitespace-pre-line text-muted-foreground wrap-anywhere">Grund: {closing.reason}</p>
        </div>
      )}
      {standing && <StandingAcceptance acceptance={standing} work={work} />}
      {withdrawn.length > 0 && (
        <ul className="divide-y">
          {withdrawn.map((acceptance) => (
            <li key={acceptance.id} className="space-y-1 py-3 wrap-anywhere first:pt-0 last:pb-0">
              <p className="flex flex-wrap items-center gap-2">
                <StatusPill domain="offerAcceptance" state="withdrawn">
                  Zurückgenommen
                </StatusPill>
                {`Annahme von Revision ${acceptance.revision} durch ${acceptance.acceptedByName} am ${formatGermanDate(acceptance.acceptedOn)}`}
              </p>
              {acceptance.withdrawal && (
                <p className="whitespace-pre-line text-muted-foreground">
                  {`Zurückgenommen am ${formatBerlin(acceptance.withdrawal.withdrawnAt, 'date')}`}
                  {acceptance.withdrawal.withdrawnBy ? ` von ${acceptance.withdrawal.withdrawnBy}` : ''}
                  {`: ${acceptance.withdrawal.reason}`}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StandingAcceptance({ acceptance, work }: { acceptance: OfferAcceptance; work: OfferWork | null }) {
  return (
    <div className="space-y-4">
      <div className="space-y-1 wrap-anywhere">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {`Revision ${acceptance.revision} angenommen von ${acceptance.acceptedByName} am ${formatGermanDate(acceptance.acceptedOn)}`}
          {acceptance.late && (
            <StatusPill domain="offerAcceptance" state="late">
              Nach Ablauf der Gültigkeit
            </StatusPill>
          )}
        </p>
        <p className="text-muted-foreground">
          {`Per ${ACCEPTANCE_CHANNEL_LABELS[acceptance.channel]}`}
          {acceptance.recordedBy ? ` · Annahme erfasst von ${acceptance.recordedBy}` : ' · Annahme erfasst'}
        </p>
        {acceptance.note && <p className="whitespace-pre-line text-muted-foreground">{acceptance.note}</p>}
        {acceptance.skontoTier && <p>{`Skonto für Anzahlung: ${skontoTierText(acceptance.skontoTier)}`}</p>}
        {acceptance.skontoNoneTicked && <p>{`Skonto für Anzahlung: ${SKONTO_NONE_TICKED_LABEL}`}</p>}
        {acceptance.document && (
          <p>
            {'Beleg der Annahme: '}
            <TextLink href={`/dokumente?document=${acceptance.document.id}`}>
              {acceptance.document.name}
            </TextLink>
          </p>
        )}
        {work && (
          <p>
            {`In Arbeit als ${work.kind === 'job' ? 'Auftrag' : 'Projekt'} `}
            <OfferWorkLink work={work} />
          </p>
        )}
      </div>
      <div className="space-y-3">
        <SectionTitle className="text-foreground">Auftragsumfang</SectionTitle>
        <AcceptedScopeList scope={acceptance.scope} totals={acceptance.totals} />
      </div>
    </div>
  );
}

/** The Auftragsumfang with its prices and totals, as the office reads it on the offer and on its work. */
export function AcceptedScopeList({ scope, totals }: { scope: AcceptedScopeSection[]; totals: ScopeTotals }) {
  return (
    <div className="space-y-3">
      {scope.map((section) => (
        <ScopeSection key={section.number} section={section} />
      ))}
      <ScopeTotalsList totals={totals} />
    </div>
  );
}

/** Netto, Umsatzsteuer and Brutto of an Auftragsumfang, under an optional heading line. */
export function ScopeTotalsList({ totals, title }: { totals: ScopeTotals; title?: string }) {
  return (
    <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-t pt-3 tabular-nums">
      {title && <dt className="col-span-2 font-medium">{title}</dt>}
      <dt className="text-muted-foreground">Netto</dt>
      <dd className="text-right">{formatScreenEuroCents(totals.netCents)}</dd>
      <dt className="text-muted-foreground">Umsatzsteuer</dt>
      <dd className="text-right">{formatScreenEuroCents(totals.taxCents)}</dd>
      <dt className="font-medium">Brutto</dt>
      <dd className="text-right font-medium">{formatScreenEuroCents(totals.grossCents)}</dd>
    </dl>
  );
}

/**
 * One Titel of the Auftragsumfang: its lines with their descriptions, quantity and amount, a chosen
 * option marked, a Nachlass or Zuschlag with its amount as the revision froze it.
 */
function ScopeSection({ section }: { section: AcceptedScopeSection }) {
  return (
    <div className="space-y-1">
      <p className="flex justify-between gap-4 font-medium wrap-anywhere">
        <span>{`${section.number}. ${section.title}`}</span>
        <span className="shrink-0 tabular-nums">{formatScreenEuroCents(section.netCents)}</span>
      </p>
      <ul className="divide-y">
        {section.positions.map((position, index) =>
          position.kind === 'adjustment' ? (
            <li key={position.number} className="flex justify-between gap-4 py-1.5">
              <span className="min-w-0 space-y-0.5 wrap-anywhere">
                <span className="flex flex-wrap items-center gap-2">
                  {`${position.number} ${position.name}`}
                  <Badge variant="secondary">
                    {position.adjustment.direction === 'rabatt' ? 'Nachlass' : 'Zuschlag'}
                  </Badge>
                </span>
                {position.description && (
                  <span className="block whitespace-pre-line text-muted-foreground">
                    {position.description}
                  </span>
                )}
              </span>
              <span className="shrink-0 tabular-nums">{formatScreenEuroCents(position.amountCents)}</span>
            </li>
          ) : position.kind === 'text' ? (
            <li key={`text-${index}`} className="py-1.5 wrap-anywhere">
              {position.name}
              {position.description && (
                <span className="block whitespace-pre-line text-muted-foreground">
                  {position.description}
                </span>
              )}
            </li>
          ) : (
            <li key={position.number} className="flex justify-between gap-4 py-1.5">
              <span className="min-w-0 space-y-0.5 wrap-anywhere">
                <span className="flex flex-wrap items-center gap-2">
                  {`${position.number} ${position.name}`}
                  {position.option === 'bedarf' && <Badge variant="secondary">Bedarfsposition</Badge>}
                  {position.option === 'alternative' && (
                    <Badge variant="secondary">{`Statt ${position.replaces ?? ''}`}</Badge>
                  )}
                </span>
                {position.description && (
                  <span className="block whitespace-pre-line text-muted-foreground">
                    {position.description}
                  </span>
                )}
                <span className="block text-muted-foreground tabular-nums">
                  {`${formatQuantity(position.quantity)} ${position.unitLabel}`}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{formatScreenEuroCents(position.amountCents)}</span>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}
