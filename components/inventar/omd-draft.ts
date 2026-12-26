import { useRef } from 'react';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { ActionFailure } from '@/lib/action-result';
import { OMD_FAILURE_REASONS, type OmdPartOutcome, type OmdStop } from '@/lib/inventory/omd-schemas';
import { isInventoryUnitCode, type InventoryUnitCode } from '@/lib/inventory/units';
import {
  abandonWholesalerImport,
  confirmWholesalerImport,
  previewWholesalerImport,
  previewWholesalerPrices,
} from '@/lib/inventory/wholesaler-import-actions';
import type {
  WholesalerImportResult,
  WholesalerPricePreview,
} from '@/lib/inventory/wholesaler-import-schemas';

/** A fetched batch as the office checks it before „Übernehmen“. */
export type OmdPreview = {
  importId: string;
  /** The unit codes of the staged answers; OMD names standard units, so each maps to itself. */
  units: string[];
  prices: WholesalerPricePreview;
  surcharged: string[];
  refused: OmdPartOutcome['refused'];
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

/** Drops an OMD draft the office leaves; a failure leaves it for the person's 12-hour sweep. */
async function dropOmdDraft(importId: string): Promise<boolean> {
  const dropped = await abandonWholesalerImport({ importId }).catch(() => null);
  return dropped?.success ?? false;
}

export function abandonOmdDraft(importId: string): void {
  void dropOmdDraft(importId);
}

/**
 * The OMD draft an article dialog shows, dropped when the dialog closes by any
 * of its ways. The close owns it, since an effect may not start a write.
 */
export function useOmdDraftOnClose(onOpenChange: (open: boolean) => void) {
  const held = useRef<string | null>(null);
  const track = (importId: string | null) => {
    // A fetch after leaving and reopening the „Preise“ tab replaces the draft the tab showed.
    if (importId && held.current && held.current !== importId) abandonOmdDraft(held.current);
    held.current = importId;
  };
  const close = (open: boolean) => {
    if (!open && held.current) {
      abandonOmdDraft(held.current);
      held.current = null;
    }
    onOpenChange(open);
  };
  return { track, close };
}

export function omdFailureText(result: ActionFailure | null, fallback: string): string {
  return result ? describeFailure(result.error, OMD_FAILURE_MESSAGES, fallback) : fallback;
}

export function unitMapping(units: readonly string[]): Record<string, InventoryUnitCode | null> {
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
