'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { ListRow } from '@/components/ui/list-row';
import { usePendingTask } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { lookUpIdsBasketArticles } from '@/lib/inventory/omd-actions';
import type { OmdBasketLookup } from '@/lib/inventory/omd-schemas';
import { getInventoryUnitLabel } from '@/lib/inventory/types';
import type { WholesalerImportResult } from '@/lib/inventory/wholesaler-import-schemas';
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
// answers; C21c's preview shows them, and „In den Katalog übernehmen“ writes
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
  const { run, isPending } = usePendingTask();

  const lookUp = () =>
    run(async () => {
      setError(null);
      if (shown?.preview) abandonOmdDraft(shown.preview.importId);
      setShown(null);
      const looked = await lookUpIdsBasketArticles(basketId).catch(() => null);
      if (!looked?.success) {
        setError(looked ? describeFailure(looked, LOOKUP_MESSAGES, FETCH_FAILED) : FETCH_FAILED);
        return;
      }
      const { importId, found, surcharged, refused, stopped } = looked.lookup;
      if (importId === null) {
        setShown({ found, preview: null, refused, stopped });
        return;
      }
      const next = await previewOmdBatch(importId, { surcharged, refused, stopped });
      if ('error' in next) setError(next.error);
      else setShown({ found, preview: next.preview, refused, stopped });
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
    <section aria-label="Beim Großhandel gefunden" className="space-y-3">
      <p className="text-sm font-medium">Beim Großhandel gefunden</p>
      <RevealedImportRows
        rows={found}
        rowKey={(article) => article.articleNumber}
        renderRow={(article) => (
          <ListRow variant="plain" rowId={`omd-found-${article.articleNumber}`}>
            <p className="text-sm font-medium wrap-anywhere">{article.name || 'Ohne Bezeichnung'}</p>
            <p className="text-xs text-muted-foreground">Nr. {article.articleNumber}</p>
            <p className="text-sm">{foundPriceText(article)}</p>
          </ListRow>
        )}
      />
    </section>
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
      </>
    );
  }
  return (
    <>
      <FoundArticles found={shown.found} />
      <OmdPreviewView preview={shown.preview} />
    </>
  );
}

/**
 * The lookup on a received basket's page, offered only where it can work:
 * `articles` article numbers match nothing and a login of a wholesaler with
 * OMD is stored.
 */
export function IdsBasketOmdLookup({
  basketId,
  articles,
  disabled,
}: {
  basketId: string;
  articles: number;
  /** While the takeover runs. */
  disabled: boolean;
}) {
  const { shown, error, isPending, lookUp, confirm, discard } = useBasketLookup(basketId);
  const preview = shown?.preview ?? null;
  return (
    <section className="space-y-3 border-y py-3" aria-label="Unbekannte Artikelnummern">
      <p className="text-sm text-muted-foreground">{introText(articles)}</p>
      {shown && <LookupAnswer shown={shown} />}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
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
      <ErrorText>{error}</ErrorText>
    </section>
  );
}
