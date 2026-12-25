'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { RegionLoadError } from '@/components/shared/region-load-error';
import { Section } from '@/components/shared/section';
import { SectionTitle } from '@/components/shared/section-title';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { ListRow } from '@/components/ui/list-row';
import { usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { formatEuroCents } from '@/lib/document-rendering/format';
import type { OmdBasketLookup } from '@/lib/inventory/omd-schemas';
import { getInventoryUnitLabel } from '@/lib/inventory/types';
import type { IdsBasketDetail } from '@/lib/ids/basket-schemas';
import type { WholesalerImportResult } from '@/lib/inventory/wholesaler-import-schemas';
import { requestBasketLookup } from './ids-basket-omd-request';
import { RevealedImportRows } from './inventory-import-outcomes';
import { abandonOmdDraft } from './omd-draft';
import {
  confirmBatch,
  FETCH_FAILED,
  OMD_FAILURE_MESSAGES,
  OmdPreviewView,
  OmdRefusedArticles,
  OmdStopNote,
  previewOmdBatch,
  type OmdPreview,
} from './omd-refresh-dialog';

// „Beim Großhandel nachschlagen“ on a received IDS basket
// (werk-flow/werkflow-planning#961): the server asks the basket's wholesaler
// for the lines that match no article and no catalog row and stages the
// answers, 25 article numbers per press; C21c's preview shows them, and „In den Katalog übernehmen“ writes
// the catalog rows, which the lines then propose. The takeover never waits on
// it, and the office's decisions on the lines stay.

const LOOKUP_MESSAGES: Readonly<Partial<Record<string, string>>> = {
  ...OMD_FAILURE_MESSAGES,
  basket_not_found: 'Diesen Warenkorb gibt es nicht mehr.',
  basket_closed: 'Dieser Warenkorb ist schon abgeschlossen. Lade die Seite neu.',
  nothing_to_look_up: 'Jede Position hat inzwischen einen Artikel oder Katalogartikel. Lade die Seite neu.',
};

/** What the wholesaler answered: the preview of its found articles, or only what it refused. */
type Shown = {
  found: OmdBasketLookup['found'];
  preview: OmdPreview | null;
  refused: OmdBasketLookup['refused'];
  stopped: OmdBasketLookup['stopped'];
  next: OmdBasketLookup['next'];
};

/** „2 Positionen passen …“, the sentence above the button. */
function introText(articles: number): string {
  const lines = articles === 1 ? '1 Artikelnummer passt' : `${articles} Artikelnummern passen`;
  return `${lines} zu keinem Artikel und keinem Katalogartikel. Schlag sie beim Großhandel nach; bis zur Übernahme in den Katalog ändert sich nichts.`;
}

function confirmedText(result: WholesalerImportResult): string {
  const written = result.created + result.changed;
  return written === 1
    ? 'Übernommen. 1 Artikel steht jetzt im Großhandelskatalog.'
    : `Übernommen. ${written} Artikel stehen jetzt im Großhandelskatalog.`;
}

/** „Nettopreis 123,45 € je 100 Meter“. */
function foundPriceText(article: OmdBasketLookup['found'][number]): string {
  const kind = article.priceKind === 'net' ? 'Nettopreis' : 'Listenpreis';
  const unit = getInventoryUnitLabel(article.unit);
  const per = article.priceQuantity === 1 ? unit : `${article.priceQuantity} ${unit}`;
  return `${kind} ${formatEuroCents(article.priceCents)} je ${per}`;
}

/** The lookup's state: what the wholesaler answered, the failure, and the pending flag of both steps. */
function useBasketLookup(basketId: string) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const [shown, setShown] = useState<Shown | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Where the next press starts: after the last article number asked, so a refused one never blocks the rest.
  const [after, setAfter] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();

  // A new answer replaces the shown one only once it is ready: the old preview's draft is
  // abandoned then, and the cursor moves on, so a failed step keeps both and a retry asks again.
  const replaceShown = (next: Shown) => {
    if (shown?.preview) abandonOmdDraft(shown.preview.importId);
    setShown(next);
    setAfter(next.next?.after ?? null);
  };

  const lookUp = () =>
    run(async () => {
      setError(null);
      const looked = await requestBasketLookup(basketId, after);
      if (!looked?.success) {
        setError(looked ? describeFailure(looked, LOOKUP_MESSAGES, FETCH_FAILED) : FETCH_FAILED);
        return;
      }
      const { importId, found, surcharged, refused, stopped, next } = looked.lookup;
      if (importId === null) {
        replaceShown({ found, preview: null, refused, stopped, next });
        return;
      }
      const previewed = await previewOmdBatch(importId, { surcharged, refused, stopped });
      if ('error' in previewed) setError(previewed.error);
      else replaceShown({ found, preview: previewed.preview, refused, stopped, next });
    });

  const confirm = (preview: OmdPreview) =>
    run(async () => {
      setError(null);
      const next = await confirmBatch(preview);
      if ('result' in next) {
        setShown(null);
        showBanner({ variant: 'success', message: confirmedText(next.result) });
        // The lines read again and propose the new catalog articles; the office's decisions stay.
        router.refresh();
        return;
      }
      if ('preview' in next) setShown((current) => current && { ...current, preview: next.preview });
      setError(next.error);
    });

  const discard = (preview: OmdPreview) => {
    abandonOmdDraft(preview.importId);
    setShown(null);
  };

  return { shown, error, isPending, lookUp, confirm, discard };
}

/** The found articles as the catalog will hold them. */
function FoundArticles({ found }: { found: OmdBasketLookup['found'] }) {
  return (
    <section aria-label="Beim Großhandel gefunden" className="space-y-1">
      <SectionTitle className="text-foreground">Beim Großhandel gefunden</SectionTitle>
      <RevealedImportRows
        flat
        rows={found}
        rowKey={(article) => article.articleNumber}
        renderRow={(article) => (
          <ListRow variant="record" rowId={`omd-found-${article.articleNumber}`}>
            <p className="text-sm font-semibold wrap-anywhere">{article.name || 'Ohne Bezeichnung'}</p>
            <p className="text-xs text-muted-foreground">Nr. {article.articleNumber}</p>
            <p className="text-sm tabular-nums">{foundPriceText(article)}</p>
          </ListRow>
        )}
      />
    </section>
  );
}

/** „Noch 3 Artikelnummern …“: the numbers after this part, which the next press asks for. */
function RemainingNote({ next }: { next: OmdBasketLookup['next'] }) {
  if (!next) return null;
  const numbers = next.remaining === 1 ? '1 Artikelnummer ist' : `${next.remaining} Artikelnummern sind`;
  return (
    <p className="text-sm text-muted-foreground">
      Noch {numbers} nicht abgefragt. „Beim Großhandel nachschlagen“ fragt sie als Nächstes ab.
    </p>
  );
}

/** The wholesaler's answer: found articles with the preview, or the refusals alone. */
function LookupAnswer({ shown }: { shown: Shown }) {
  if (!shown.preview) {
    return (
      <>
        <p className="text-sm">Der Großhandel hat keine dieser Artikelnummern gefunden.</p>
        <OmdStopNote stopped={shown.stopped} />
        <OmdRefusedArticles refused={shown.refused} />
        <RemainingNote next={shown.next} />
      </>
    );
  }
  return (
    <>
      <FoundArticles found={shown.found} />
      <OmdPreviewView preview={shown.preview} />
      <RemainingNote next={shown.next} />
    </>
  );
}

/** „Beim Großhandel nachschlagen“, or „Verwerfen“ and „In den Katalog übernehmen“ beside an open preview. */
function LookupActions({
  lookup,
  disabled,
}: {
  lookup: ReturnType<typeof useBasketLookup>;
  disabled: boolean;
}) {
  const { shown, isPending, lookUp, confirm, discard } = lookup;
  const preview = shown?.preview ?? null;
  return (
    <div className="flex flex-wrap gap-2">
      {preview ? (
        <>
          <Button
            type="button"
            variant="outline"
            disabled={disabled || isPending}
            onClick={() => discard(preview)}
          >
            Verwerfen
          </Button>
          <Button
            type="button"
            variant="outline"
            pending={isPending}
            disabled={disabled || isPending}
            onClick={() => void confirm(preview)}
          >
            In den Katalog übernehmen
          </Button>
        </>
      ) : (
        <Button
          type="button"
          variant="outline"
          pending={isPending}
          disabled={disabled || isPending}
          onClick={() => void lookUp()}
        >
          Beim Großhandel nachschlagen
        </Button>
      )}
    </div>
  );
}

/**
 * The lookup on a received basket's page, offered only where it can work:
 * article numbers match nothing and a login of a wholesaler with OMD is
 * stored. A failed read of the login fails this region alone. The lookup's
 * state lives here, whatever a later page read says, so an open preview and
 * the cursor outlast a refresh whose login read fails.
 */
export function IdsBasketOmdLookup({
  basketId,
  lookup,
  disabled,
}: {
  basketId: string;
  lookup: IdsBasketDetail['omdLookup'];
  /** While the takeover runs. */
  disabled: boolean;
}) {
  const state = useBasketLookup(basketId);
  const { shown, error } = state;
  if (lookup.status === 'none' && !shown) return null;
  const content = (
    <div className="space-y-3">
      {lookup.status === 'failed' && (
        <RegionLoadError title="Großhandelszugang nicht lesbar">
          Ob du Positionen beim Großhandel nachschlagen kannst, ist gerade nicht lesbar. Die Bestellung kannst
          du trotzdem übernehmen.
        </RegionLoadError>
      )}
      {shown && (
        <div className="space-y-3 pt-2.5">
          <LookupAnswer shown={shown} />
        </div>
      )}
      {(lookup.status === 'offered' || shown?.preview != null) && (
        <LookupActions lookup={state} disabled={disabled} />
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  );
  return (
    <Section
      title="Unbekannte Artikelnummern"
      {...(lookup.status === 'offered' && { note: introText(lookup.articles) })}
      state={{ kind: 'ready', content }}
    />
  );
}
