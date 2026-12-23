'use client';

import { useLayoutEffect, useRef, useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { ListRow } from '@/components/ui/list-row';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { usePendingTask } from '@/hooks/use-server-action';
import { useReportPending } from '@/hooks/use-report-pending';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { ActionFailure } from '@/lib/action-result';
import {
  fetchOmdArticlePrice,
  fetchOmdPriceRefreshPart,
  startOmdPriceRefresh,
} from '@/lib/inventory/omd-actions';
import { OMD_FAILURE_REASONS, type OmdPartOutcome, type OmdStop } from '@/lib/inventory/omd-schemas';
import type { InventorySupplier } from '@/lib/inventory/types';
import { isInventoryUnitCode, type InventoryUnitCode } from '@/lib/inventory/units';
import {
  confirmWholesalerImport,
  previewWholesalerImport,
  previewWholesalerPrices,
} from '@/lib/inventory/wholesaler-import-actions';
import type {
  WholesalerImportResult,
  WholesalerPricePreview,
} from '@/lib/inventory/wholesaler-import-schemas';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { RevealedImportRows } from './inventory-import-outcomes';
import { abandonOmdDraft } from './omd-draft';
import { WholesalerPriceChanges } from './wholesaler-price-changes';

// Prices from a wholesaler's Open Masterdata service (werk-flow/werkflow-planning#770):
// one article from its „Preise“ tab, or one wholesaler's own articles in parts;
// a received basket's lookup (ids-basket-omd-lookup.tsx) reuses the preview.
// The server stages each answer in a draft batch; the existing wholesaler
// preview and confirm show and write the price changes. Nothing changes
// before „Übernehmen“.

type Refused = OmdPartOutcome['refused'];

/** A fetched batch as the office checks it before „Übernehmen“. */
export type OmdPreview = {
  importId: string;
  /** The unit codes of the staged answers; OMD names standard units, so each maps to itself. */
  units: string[];
  prices: WholesalerPricePreview;
  surcharged: string[];
  refused: Refused;
  stopped: OmdStop | null;
};

export const OMD_FAILURE_MESSAGES: Readonly<Partial<Record<string, string>>> = {
  ...OMD_FAILURE_REASONS,
  not_connected:
    'Für diesen Großhändler ist kein Zugang für Preisabfragen eingerichtet. Ein Admin richtet ihn in den Einstellungen ein.',
  no_reference: 'Dieser Artikel hat keinen bevorzugten Lieferanten mit Artikelnummer.',
  no_articles: 'Kein aktiver Artikel hat diesen Großhändler als bevorzugten Lieferanten mit Artikelnummer.',
  supplier_not_found: 'Diesen Lieferanten gibt es nicht mehr. Wähle einen anderen.',
  import_not_found: 'Diese Abfrage gilt nicht mehr. Hol die Preise noch einmal.',
};
export const FETCH_FAILED =
  'Die Preise konnten nicht abgefragt werden. Es wurde nichts geändert. Versuch es noch einmal.';
const CONFIRM_FAILED = 'Die Preise konnten nicht übernommen werden. Versuch es noch einmal.';
const STOP_MESSAGES: Readonly<Record<OmdStop, string>> = {
  access_denied: OMD_FAILURE_REASONS.access_denied,
  throttled: OMD_FAILURE_REASONS.throttled,
  timeout: 'Der Großhandel hat mehrmals nicht geantwortet.',
};

function omdFailureText(result: ActionFailure | null, fallback: string): string {
  return result ? describeFailure(result.error, OMD_FAILURE_MESSAGES, fallback) : fallback;
}

function unitMapping(units: readonly string[]): Record<string, InventoryUnitCode | null> {
  return Object.fromEntries(units.map((unit) => [unit, isInventoryUnitCode(unit) ? unit : null]));
}

/** Ends the staging of a fetched batch and prices the own articles; drops the batch on a failure. */
export async function previewOmdBatch(
  importId: string,
  extras: Pick<OmdPreview, 'surcharged' | 'refused' | 'stopped'>,
): Promise<{ preview: OmdPreview } | { error: string }> {
  const previewed = await previewWholesalerImport({ importId }).catch(() => null);
  if (!previewed?.success) {
    abandonOmdDraft(importId);
    return { error: omdFailureText(previewed, FETCH_FAILED) };
  }
  const priced = await previewWholesalerPrices({ importId, rebates: null }).catch(() => null);
  if (!priced?.success) {
    abandonOmdDraft(importId);
    return { error: omdFailureText(priced, FETCH_FAILED) };
  }
  return {
    preview: {
      importId,
      units: previewed.effects.units.map((unit) => unit.unitText),
      prices: priced.prices,
      ...extras,
    },
  };
}

/** Writes the shown changes. Prices or references another session changed since the preview
 *  price the articles again for the office to check. */
export async function confirmBatch(
  preview: OmdPreview,
): Promise<{ result: WholesalerImportResult } | { preview: OmdPreview; error: string } | { error: string }> {
  const confirmed = await confirmWholesalerImport({
    importId: preview.importId,
    unitMapping: unitMapping(preview.units),
    rebates: preview.prices.rebates,
    priceFingerprint: preview.prices.fingerprint,
  }).catch(() => null);
  if (confirmed?.success) return { result: confirmed.result };
  if (confirmed?.error !== 'prices_changed') return { error: omdFailureText(confirmed, CONFIRM_FAILED) };
  const priced = await previewWholesalerPrices({
    importId: preview.importId,
    rebates: preview.prices.rebates,
  }).catch(() => null);
  if (!priced?.success) return { error: CONFIRM_FAILED };
  return {
    preview: { ...preview, prices: priced.prices },
    error:
      'Preise oder Lieferanten eigener Artikel haben sich seit der Abfrage geändert. Prüfe die Preise und übernimm dann.',
  };
}

/** Why a fetch stopped before its last article. */
export function OmdStopNote({ stopped }: { stopped: OmdStop | null }) {
  if (!stopped) return null;
  return (
    <p className="text-sm text-warning-text">
      {STOP_MESSAGES[stopped]} Die weiteren Artikel wurden nicht abgefragt; ihre Preise bleiben unverändert.
    </p>
  );
}

/** The articles a fetch asked for and the wholesaler refused, each with its reason. */
export function OmdRefusedArticles({ refused }: { refused: Refused }) {
  // Hidden while empty: the wholesaler answered for every article.
  if (refused.length === 0) return null;
  return (
    <section aria-label="Nicht abgefragte Artikel" className="space-y-3">
      <p className="text-sm font-medium">Artikel ohne neuen Preis</p>
      <RevealedImportRows
        rows={refused}
        rowKey={(row) => row.articleNumber}
        renderRow={(row) => (
          <ListRow variant="plain" rowId={`omd-refused-${row.articleNumber}`}>
            <p className="text-xs text-muted-foreground">Nr. {row.articleNumber}</p>
            <p className="text-sm text-destructive">{row.reason}</p>
          </ListRow>
        )}
      />
    </section>
  );
}

/** The price changes of a fetched batch, the surcharge notes and the refused articles. */
export function OmdPreviewView({ preview }: { preview: OmdPreview }) {
  return (
    <>
      <OmdStopNote stopped={preview.stopped} />
      <WholesalerPriceChanges
        prices={preview.prices}
        origin="omd"
        unitMapping={unitMapping(preview.units)}
        rebateTexts={{}}
        rebateErrors={{}}
        disabled
        onRebateChange={() => undefined}
        onRebateCommit={() => undefined}
      />
      {preview.surcharged.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Enthält Metallzuschlag laut Großhandel: {preview.surcharged.join(', ')}
        </p>
      )}
      <OmdRefusedArticles refused={preview.refused} />
    </>
  );
}

function omdResultText(result: WholesalerImportResult): string {
  if (result.ownPricesChanged === 0)
    return 'Übernommen. Kein Preis eines eigenen Artikels hat sich geändert.';
  return result.ownPricesChanged === 1
    ? 'Übernommen. 1 Preis eines eigenen Artikels gilt ab heute.'
    : `Übernommen. ${result.ownPricesChanged} Preise eigener Artikel gelten ab heute.`;
}

/** The article fetch's state: the fetched preview and the failure; a confirm's result shows as a Banner. */
function useOmdArticleFetch(itemId: string, onDraftChange: (importId: string | null) => void) {
  const { showBanner } = useBanner();
  const [preview, setShown] = useState<OmdPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();
  const setPreview = (next: OmdPreview | null) => {
    onDraftChange(next?.importId ?? null);
    setShown(next);
  };

  const fetchPrice = () =>
    run(async () => {
      setError(null);
      if (preview) abandonOmdDraft(preview.importId);
      setPreview(null);
      const fetched = await fetchOmdArticlePrice({ itemId }).catch(() => null);
      if (!fetched?.success) {
        setError(omdFailureText(fetched, FETCH_FAILED));
        return;
      }
      const next = await previewOmdBatch(fetched.importId, {
        surcharged: fetched.surcharged,
        refused: [],
        stopped: null,
      });
      if ('error' in next) setError(next.error);
      else setPreview(next.preview);
    });

  const confirm = (shown: OmdPreview) =>
    run(async () => {
      setError(null);
      const next = await confirmBatch(shown);
      if ('result' in next) {
        setPreview(null);
        showBanner({ variant: 'success', message: omdResultText(next.result) });
        return;
      }
      if ('preview' in next) setPreview(next.preview);
      setError(next.error);
    });

  const discard = (shown: OmdPreview) => {
    abandonOmdDraft(shown.importId);
    setError(null);
    setPreview(null);
  };

  return { preview, error, isPending, fetchPrice, confirm, discard };
}

/** Preview today's price from the preferred wholesaler before accepting it. */
export function OmdArticleFetch({
  itemId,
  onPendingChange,
  onDraftChange,
}: {
  itemId: string;
  onPendingChange: (pending: boolean) => void;
  /** The draft the section shows, for the article dialog to drop when it closes. */
  onDraftChange: (importId: string | null) => void;
}) {
  const { preview, error, isPending, fetchPrice, confirm, discard } = useOmdArticleFetch(
    itemId,
    onDraftChange,
  );
  useReportPending(isPending, onPendingChange);
  const firstAction = useRef<HTMLButtonElement>(null);
  const showingPreview = preview !== null;
  const wasShowingPreview = useRef(showingPreview);
  // Recover lost focus without interrupting someone already typing a manual price.
  useLayoutEffect(() => {
    if (isPending || wasShowingPreview.current === showingPreview) return;
    wasShowingPreview.current = showingPreview;
    const active = document.activeElement;
    if (active === document.body || active === firstAction.current?.closest('[role="dialog"]')) {
      firstAction.current?.focus();
    }
  }, [isPending, showingPreview]);
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Fragt den heutigen Preis beim bevorzugten Lieferanten ab. Bis „Übernehmen“ ändert sich nichts.
      </p>
      {preview && <OmdPreviewView preview={preview} />}
      <div className="flex flex-wrap gap-2">
        <Button
          ref={firstAction}
          type="button"
          variant="outline"
          disabled={isPending}
          pending={!preview && isPending}
          onClick={preview ? () => discard(preview) : fetchPrice}
        >
          {preview ? 'Verwerfen' : 'Beim Großhandel abrufen'}
        </Button>
        {preview && (
          <Button type="button" variant="outline" pending={isPending} onClick={() => confirm(preview)}>
            Übernehmen
          </Button>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

type RefreshStep = { kind: 'choose' } | { kind: 'preview'; preview: OmdPreview; supplierId: string };

/** Asks the wholesaler part by part, reporting the progress; the preview, or the failure's sentence. */
async function fetchAllParts(
  supplierId: string,
  onProgress: (read: number, total: number) => void,
): Promise<{ preview: OmdPreview } | { error: string }> {
  const started = await startOmdPriceRefresh({ supplierId }).catch(() => null);
  if (!started?.success) return { error: omdFailureText(started, FETCH_FAILED) };
  const { importId, articles } = started;
  const extras: Pick<OmdPreview, 'surcharged' | 'refused' | 'stopped'> = {
    surcharged: [],
    refused: [],
    stopped: null,
  };
  let read = 0;
  let after: string | null = null;
  let timeouts = 0;
  onProgress(read, articles);
  do {
    const part: Awaited<ReturnType<typeof fetchOmdPriceRefreshPart>> | null = await fetchOmdPriceRefreshPart({
      importId,
      after,
      timeouts,
    }).catch(() => null);
    if (!part?.success) {
      abandonOmdDraft(importId);
      return { error: omdFailureText(part, FETCH_FAILED) };
    }
    const outcome: OmdPartOutcome = part.outcome;
    read += outcome.read;
    extras.surcharged.push(...outcome.surcharged);
    extras.refused.push(...outcome.refused);
    extras.stopped = outcome.stopped;
    after = outcome.next;
    timeouts = outcome.timeouts;
    onProgress(Math.min(read, articles), articles);
  } while (after !== null);
  return previewOmdBatch(importId, extras);
}

/** The bulk refresh's state: the step, the chosen wholesaler, the progress and the failure. */
function useOmdRefresh(onOpenChange: (open: boolean) => void) {
  const { showBanner } = useBanner();
  const [step, setStep] = useState<RefreshStep>({ kind: 'choose' });
  const [supplierId, setSupplierId] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [progress, setProgress] = useState<{ read: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();
  const errors = { 'omd-refresh-supplier': supplierId ? undefined : 'Wähle den Großhändler.' };

  const reset = () => {
    setStep({ kind: 'choose' });
    setSupplierId('');
    setAttempted(false);
    setProgress(null);
    setError(null);
    onOpenChange(false);
  };

  const close = (next: boolean) => {
    if (next) return onOpenChange(true);
    if (step.kind === 'preview') abandonOmdDraft(step.preview.importId);
    reset();
  };

  const confirmShown = (shown: Extract<RefreshStep, { kind: 'preview' }>) =>
    run(async () => {
      setError(null);
      const next = await confirmBatch(shown.preview);
      if ('result' in next) {
        showBanner({ variant: 'success', message: omdResultText(next.result) });
        return reset();
      }
      if ('preview' in next) setStep({ ...shown, preview: next.preview });
      setError(next.error);
    });

  const fetchChosen = () => {
    setAttempted(true);
    if (focusFirstInvalidField(errors)) return;
    const chosen = supplierId;
    return run(async () => {
      setError(null);
      const next = await fetchAllParts(chosen, (read, total) => setProgress({ read, total }));
      setProgress(null);
      if ('error' in next) setError(next.error);
      else setStep({ kind: 'preview', preview: next.preview, supplierId: chosen });
    });
  };

  const submit = () => {
    if (step.kind === 'preview') return confirmShown(step);
    return fetchChosen();
  };

  const supplierError = attempted ? errors['omd-refresh-supplier'] : undefined;
  return { step, supplierId, setSupplierId, supplierError, progress, error, isPending, close, submit };
}

type OmdRefresh = ReturnType<typeof useOmdRefresh>;

function refreshDescription(step: RefreshStep, supplierName: (id: string) => string): string {
  if (step.kind === 'preview')
    return `Vorschau der Preise von ${supplierName(step.supplierId)}. Noch ist nichts übernommen.`;
  return 'Fragt die heutigen Preise aller Artikel ab, deren bevorzugter Lieferant dieser Großhändler ist.';
}

/** The chosen wholesaler or the preview, with the progress and the failure. */
function OmdRefreshBody({
  refresh,
  suppliers,
}: {
  refresh: OmdRefresh;
  suppliers: readonly Pick<InventorySupplier, 'id' | 'name'>[];
}) {
  const { step, progress } = refresh;
  return (
    <DialogBody className="space-y-4 py-1">
      {step.kind === 'choose' && (
        <Field label="Großhändler" htmlFor="omd-refresh-supplier" required error={refresh.supplierError}>
          <SearchableSelect
            options={suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name }))}
            value={refresh.supplierId}
            onChange={refresh.setSupplierId}
            placeholder="Großhändler wählen"
            searchPlaceholder="Großhändler suchen …"
            emptyMessage="Kein Großhändler gefunden."
            disabled={refresh.isPending}
          />
        </Field>
      )}
      {step.kind === 'preview' && <OmdPreviewView preview={step.preview} />}
      {progress && (
        <p className="text-sm text-muted-foreground" role="status">
          Die Preise werden abgefragt … {progress.read.toLocaleString('de-DE')} von{' '}
          {progress.total.toLocaleString('de-DE')} Artikeln
        </p>
      )}
      <ErrorText>{refresh.error}</ErrorText>
    </DialogBody>
  );
}

/** „Preise vom Großhandel holen“: every own article of one wholesaler, with the preview before „Übernehmen“. */
export function OmdRefreshDialog({
  open,
  onOpenChange,
  suppliers,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  suppliers: readonly Pick<InventorySupplier, 'id' | 'name'>[];
}) {
  const refresh = useOmdRefresh(onOpenChange);
  const { step, isPending } = refresh;
  const supplierName = (id: string) => suppliers.find((supplier) => supplier.id === id)?.name ?? '';
  return (
    <Dialog open={open} onOpenChange={refresh.close} pending={isPending}>
      <DialogContent size="3xl">
        <DialogHeader>
          <DialogTitle>Preise vom Großhandel holen</DialogTitle>
          <DialogDescription>{refreshDescription(step, supplierName)}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void refresh.submit();
          }}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <OmdRefreshBody refresh={refresh} suppliers={suppliers} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => refresh.close(false)} disabled={isPending}>
              {step.kind === 'preview' ? 'Verwerfen' : 'Abbrechen'}
            </Button>
            <Button type="submit" pending={isPending} disabled={isPending}>
              {step.kind === 'preview' ? 'Übernehmen' : 'Preise abfragen'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
