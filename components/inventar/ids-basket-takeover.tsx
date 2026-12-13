'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { TextLink } from '@/components/ui/text-link';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { SectionTitle } from '@/components/shared/section-title';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { untilPageLeaves, usePendingTask, useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { discardIdsBasket, takeOverIdsBasket } from '@/lib/ids/basket-actions';
import { articleFitsUnit, keptBasketChoice, unitMismatchMessage } from '@/lib/ids/basket-proposals';
import type { IdsBasketDecision, IdsBasketDetail, IdsBasketLineView } from '@/lib/ids/basket-schemas';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatBerlinDateTime, formatGermanDate } from '@/lib/utils';
import { articleId, BasketLine, choiceId, type LineDecision } from './ids-basket-line';
import { IdsBasketOmdLookup } from './ids-basket-omd-lookup';

// The office's review of a received IDS basket (werk-flow/werkflow-planning#944,
// design sections 4 and 7): one decision per line, proposed by the server, and
// „Bestellung übernehmen“ creates one order from the stored lines. Prices are
// shown, never applied.

const NO_VALUE = '—';
const TARGET_LABEL: Record<IdsBasketDetail['target']['kind'], string> = {
  job: 'Auftrag',
  project: 'Projekt',
  location: 'Lager',
};

const TAKE_OVER_MESSAGES = {
  basket_not_found: 'Diesen Warenkorb gibt es nicht mehr.',
  basket_closed: 'Dieser Warenkorb ist schon abgeschlossen. Lade die Seite neu.',
  nothing_to_take_over: 'Nimm mindestens eine Position in die Bestellung auf.',
  work_cancelled:
    'Der Auftrag oder das Projekt ist storniert. Verwirf den Warenkorb und lege die Bestellung bei Bedarf von Hand an.',
  work_changed: 'Der Auftrag wurde inzwischen in ein anderes Projekt verschoben. Lade die Seite neu.',
  job_not_found: 'Den Auftrag gibt es nicht mehr. Verwirf den Warenkorb.',
  project_not_found: 'Das Projekt gibt es nicht mehr. Verwirf den Warenkorb.',
  location_not_found: 'Das Lager ist nicht mehr aktiv. Verwirf den Warenkorb oder aktiviere das Lager.',
  supplier_not_found: 'Den Großhändler gibt es nicht mehr. Verwirf den Warenkorb.',
  catalog_article_not_found: 'Ein Katalogartikel ist nicht mehr im Großhandelskatalog. Lade die Seite neu.',
  item_archived:
    'Ein Artikel aus dem Katalog ist archiviert. Wähle für diese Position einen anderen Artikel.',
  unit_changed: 'Bei einer Position passt die Einheit nicht zum Artikel.',
  reference_matches: 'Für eine Position gibt es inzwischen einen Artikel. Lade die Seite neu.',
  item_not_found: 'Ein gewählter Artikel ist nicht mehr da. Wähle einen anderen.',
  order_line_quantity_too_large: 'Eine Menge ist für eine Bestellposition zu groß.',
};
const TAKE_OVER_FAILED = 'Die Bestellung konnte nicht übernommen werden. Versuche es noch einmal.';

/** What a line refusal of the database says at its line, beside the form's sentence. */
const LINE_REFUSAL_TEXT = new Map<string, string>([
  [
    'unit_changed',
    'Einheit passt nicht zum Artikel. Wähle einen anderen Artikel oder nimm die Position nicht auf.',
  ],
  ['reference_matches', 'Für diese Position gibt es inzwischen einen Artikel. Lade die Seite neu.'],
  ['item_not_found', 'Diesen Artikel gibt es nicht mehr. Wähle einen anderen.'],
  ['catalog_article_not_found', 'Diesen Katalogartikel gibt es nicht mehr. Lade die Seite neu.'],
  ['order_line_quantity_too_large', 'Diese Menge ist für eine Bestellposition zu groß.'],
]);

/** „KW 51/2026“, a delivery date, or none. */
function deliveryLabel(header: IdsBasketDetail['header']): string | null {
  if (header.deliveryDate) return formatGermanDate(header.deliveryDate.slice(0, 10));
  if (header.deliveryWeek)
    return header.deliveryYear
      ? `KW ${header.deliveryWeek}/${header.deliveryYear}`
      : `KW ${header.deliveryWeek}`;
  return null;
}

/** The article a decision maps the line to, with the unit it counts in, or null. */
function articleOf(
  view: IdsBasketLineView,
  decision: LineDecision,
): { unit: string; purchaseUnit: string | null } | null {
  const { proposal } = view;
  if ((decision.choice === 'reference' || decision.choice === 'gtin') && 'article' in proposal)
    return proposal.article;
  if (decision.choice === 'catalog' && proposal.choice === 'catalog')
    return { unit: proposal.catalogArticle.unit, purchaseUnit: null };
  if (decision.choice === 'item' && decision.article) {
    // The reference's purchase unit converts only for the article the reference names.
    const purchaseUnit =
      proposal.choice === 'reference' && proposal.article.id === decision.article.id
        ? proposal.article.purchaseUnit
        : null;
    return { unit: decision.article.unit, purchaseUnit };
  }
  return null;
}

/** Each control's error by its id, in rendered order. */
function decisionErrors(
  lines: readonly IdsBasketLineView[],
  decisions: ReadonlyMap<number, LineDecision>,
): Record<string, string | undefined> {
  const errors: Record<string, string | undefined> = {};
  for (const view of lines) {
    const decision = decisions.get(view.position);
    if (!decision) continue;
    const article = articleOf(view, decision);
    const mismatch =
      article && !articleFitsUnit(view.unit, article)
        ? unitMismatchMessage(view.unitLabel, article.unit)
        : undefined;
    if (decision.choice === 'item') {
      errors[choiceId(view.position)] = undefined;
      errors[articleId(view.position)] = decision.article ? mismatch : 'Wähle einen Artikel.';
    } else {
      errors[choiceId(view.position)] = mismatch;
    }
  }
  const first = lines[0];
  if (first && [...decisions.values()].every((decision) => decision.choice === 'skip'))
    errors[choiceId(first.position)] = 'Nimm mindestens eine Position in die Bestellung auf.';
  return errors;
}

/** The decision the server reads: the proposal's article for gtin and catalog, the picked one for item. */
function toDecision(view: IdsBasketLineView, decision: LineDecision): IdsBasketDecision {
  const { position, proposal } = view;
  if (decision.choice === 'gtin' && proposal.choice === 'gtin')
    return { position, choice: 'gtin', itemId: proposal.article.id, baseUnit: proposal.article.unit };
  if (decision.choice === 'catalog' && proposal.choice === 'catalog')
    return { position, choice: 'catalog', catalogArticleId: proposal.catalogArticle.id };
  if (decision.choice === 'item' && decision.article)
    return { position, choice: 'item', itemId: decision.article.id, baseUnit: decision.article.unit };
  return { position, choice: decision.choice };
}

/** The takeover screen, or what became of a closed basket. */
export function IdsBasketTakeover({ basket }: { basket: IdsBasketDetail }) {
  // Another office session's takeover, discard or a new basket move the organization's signal.
  useRealtimeRouterRefresh({
    tables: [
      'inventory_page_signals',
      'jobs',
      'projects',
      // The proposals: an article, its barcode or its unit changed in another session.
      'inventory_items',
      'inventory_item_barcodes',
      // The page's access: a member who lost the office role or left reads it again.
      'organization_members',
      'employee_records',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
    ],
  });
  return (
    <div className="space-y-6">
      <BasketFacts basket={basket} />
      {basket.state === 'empfangen' ? (
        <TakeoverForm basket={basket} />
      ) : basket.state === 'uebernommen' && basket.orderId ? (
        <EmptyState
          title="Kein Warenkorb mehr offen"
          reason="Er ist schon übernommen. Seine Positionen stehen in der Bestellung."
          action={<TextLink href={`/inventar/bestellungen/${basket.orderId}`}>Bestellung öffnen</TextLink>}
        />
      ) : (
        <EmptyState
          title="Kein Warenkorb mehr offen"
          reason="Er wurde verworfen, ohne Bestellung. Öffne den Shop erneut, wenn du doch bestellen willst."
          action={<TextLink href="/inventar?tab=orders">Zu den Bestellungen</TextLink>}
        />
      )}
    </div>
  );
}

function BasketFacts({ basket }: { basket: IdsBasketDetail }) {
  const { header } = basket;
  const delivery = deliveryLabel(header);
  return (
    <section aria-label="Angaben zum Warenkorb">
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
        <dt className="text-muted-foreground">Großhändler</dt>
        <dd className="wrap-anywhere">{basket.supplierName}</dd>
        <dt className="text-muted-foreground">{TARGET_LABEL[basket.target.kind]}</dt>
        <dd className="wrap-anywhere">
          <TextLink href={basket.target.href}>{basket.target.label}</TextLink>
        </dd>
        <dt className="text-muted-foreground">Rückgabe</dt>
        <dd className="wrap-anywhere">
          {basket.returnKind === 'bestellt' ? 'Im Shop bestellt' : 'Nur Warenkorb, noch nicht bestellt'}
          {basket.returnFlagMissing && (
            <span className="block text-xs text-muted-foreground">
              Shop hat nicht gesagt, ob bestellt wurde
            </span>
          )}
        </dd>
        <dt className="text-muted-foreground">Bestellnummer</dt>
        <dd className="wrap-anywhere">{header.supplierOrderNumber ?? NO_VALUE}</dd>
        <dt className="text-muted-foreground">Kommission</dt>
        <dd className="wrap-anywhere">{header.kommission ?? NO_VALUE}</dd>
        {delivery && (
          <>
            <dt className="text-muted-foreground">Liefertermin</dt>
            <dd className="wrap-anywhere">{delivery}</dd>
          </>
        )}
        {header.modeOfShipment && (
          <>
            <dt className="text-muted-foreground">Versandart</dt>
            <dd className="wrap-anywhere">{header.modeOfShipment}</dd>
          </>
        )}
        {header.driverNote && (
          <>
            <dt className="text-muted-foreground">Hinweis für den Fahrer</dt>
            <dd className="wrap-anywhere">{header.driverNote}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Empfangen</dt>
        <dd className="wrap-anywhere">{formatBerlinDateTime(basket.receivedAt)}</dd>
      </dl>
    </section>
  );
}

/** The id of the control a line's error belongs to: the article picker for „Artikel wählen“. */
function lineControlId(position: number, decision: LineDecision | undefined): string {
  return decision?.choice === 'item' ? articleId(position) : choiceId(position);
}

/** The takeover's submit: checks every line first, then marks the line a database refusal names. */
function useTakeOver(basket: IdsBasketDetail, decisions: ReadonlyMap<number, LineDecision>) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const [attempted, setAttempted] = useState(false);
  const [lineRefusal, setLineRefusal] = useState<{
    position: number;
    controlId: string;
    message: string;
  } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();
  const errors = decisionErrors(basket.lines, decisions);
  const shownErrors: Record<string, string | undefined> = attempted ? { ...errors } : {};
  if (lineRefusal) shownErrors[lineRefusal.controlId] ??= lineRefusal.message;
  // The line's controls are disabled while the takeover runs, so the refused line takes the focus once they are back.
  useEffect(() => {
    if (!isPending && lineRefusal) focusFirstInvalidField({ [lineRefusal.controlId]: lineRefusal.message });
  }, [isPending, lineRefusal]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAttempted(true);
    setFailure(null);
    setLineRefusal(null);
    if (focusFirstInvalidField(errors)) return;
    void run(async () => {
      const result = await takeOverIdsBasket({
        basketId: basket.id,
        decisions: basket.lines.map((view) =>
          toDecision(view, decisions.get(view.position) ?? { choice: 'skip', article: null }),
        ),
      }).catch(() => null);
      // A rejected call keeps the decisions and says the takeover failed, so it can be sent again.
      if (!result) {
        setFailure(TAKE_OVER_FAILED);
        return;
      }
      if (!result.success) {
        setFailure(describeFailure(result, TAKE_OVER_MESSAGES, TAKE_OVER_FAILED));
        const message = LINE_REFUSAL_TEXT.get(result.error);
        if (result.position !== undefined && message) {
          const controlId = lineControlId(result.position, decisions.get(result.position));
          setLineRefusal({ position: result.position, controlId, message });
        }
        return;
      }
      showBanner({ variant: 'success', message: 'Die Bestellung ist übernommen.' });
      router.push(`/inventar/bestellungen/${result.orderId}`);
      return untilPageLeaves();
    });
  };
  /** A changed line drops the refusal the database gave for it. */
  const clearRefusal = (position: number) =>
    setLineRefusal((refusal) => (refusal?.position === position ? null : refusal));
  return { submit, isPending, failure, shownErrors, clearRefusal };
}

/** The office's decisions against the lines as they read now: a choice a refreshed line lost falls back. */
function keptDecisions(
  lines: readonly IdsBasketLineView[],
  chosen: ReadonlyMap<number, LineDecision>,
): ReadonlyMap<number, LineDecision> {
  return new Map(
    lines.map((view) => {
      const decision = chosen.get(view.position) ?? { choice: view.initialChoice, article: null };
      const choice = keptBasketChoice(view, decision.choice);
      return [view.position, choice === decision.choice ? decision : { choice, article: null }];
    }),
  );
}

function TakeoverForm({ basket }: { basket: IdsBasketDetail }) {
  const [chosen, setDecisions] = useState<ReadonlyMap<number, LineDecision>>(() => new Map());
  const decisions = keptDecisions(basket.lines, chosen);
  const { submit, isPending, failure, shownErrors, clearRefusal } = useTakeOver(basket, decisions);
  const change = (position: number, next: LineDecision) => {
    setDecisions((current) => new Map(current).set(position, next));
    clearRefusal(position);
  };

  return (
    <form className="space-y-4" onSubmit={submit} noValidate aria-labelledby="ids-basket-lines">
      <SectionTitle as="h2" id="ids-basket-lines">
        Positionen
      </SectionTitle>
      <p className="text-sm text-muted-foreground">
        Prüfe für jede Position den vorgeschlagenen Artikel. Mengen, Einheiten und Preise kommen unverändert
        aus dem Shop.
      </p>
      {basket.omdLookupArticles > 0 && (
        <IdsBasketOmdLookup basketId={basket.id} articles={basket.omdLookupArticles} disabled={isPending} />
      )}
      <ul className="space-y-3" aria-label="Positionen des Warenkorbs">
        {basket.lines.map((view) => (
          <BasketLine
            key={view.position}
            view={view}
            decision={decisions.get(view.position) ?? { choice: 'skip', article: null }}
            disabled={isPending}
            choiceError={shownErrors[choiceId(view.position)]}
            articleError={shownErrors[articleId(view.position)]}
            onChange={(next) => change(view.position, next)}
          />
        ))}
      </ul>
      <ErrorText>{failure}</ErrorText>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <DiscardBasket basketId={basket.id} disabled={isPending} />
        <Button type="submit" pending={isPending}>
          Bestellung übernehmen
        </Button>
      </div>
    </form>
  );
}

const DISCARD_MESSAGES = {
  basket_not_found: 'Diesen Warenkorb gibt es nicht mehr.',
  basket_closed: 'Dieser Warenkorb ist schon übernommen. Lade die Seite neu.',
};

function DiscardBasket({ basketId, disabled }: { basketId: string; disabled: boolean }) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const discard = useServerAction(discardIdsBasket);
  return (
    <ConfirmActionDialog
      trigger={
        <Button type="button" variant="outline" disabled={disabled}>
          Verwerfen
        </Button>
      }
      title="Warenkorb verwerfen?"
      description="Aus diesem Warenkorb wird keine Bestellung. Was du im Shop bestellt hast, bleibt dort bestellt."
      confirmLabel="Warenkorb verwerfen"
      variant="destructive"
      onConfirm={async () => {
        const result = await discard.run(basketId);
        if (!result.success)
          return describeFailure(result, DISCARD_MESSAGES, 'Der Warenkorb konnte nicht verworfen werden.');
        showBanner({ variant: 'success', message: 'Der Warenkorb ist verworfen.' });
        router.push('/inventar?tab=orders');
        return null;
      }}
    />
  );
}
