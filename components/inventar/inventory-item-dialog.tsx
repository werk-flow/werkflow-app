'use client';

import { useState } from 'react';

import { FormBody, type EmbeddedFormState } from '@/components/shared/form-body';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import type { ArticleTermsPage } from '@/lib/inventory/article-price-terms';
import type { InventoryCategory, InventoryLocation } from '@/lib/inventory/types';
import { isInventoryUnitCode } from '@/lib/inventory/units';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { getItemNumberFieldErrors, type ItemFormState } from './inventory-form-state';
import {
  ItemMasterDataFields,
  ItemNotesFields,
  ItemStockFields,
  ItemSupplierFields,
} from './inventory-item-form-fields';
import { parseDecimalInput } from '@/lib/ui/decimal';
import { ArticlePricesPanel } from './article-prices-panel';
import { useOmdDraftOnClose } from './omd-draft';
import { ArticleSuppliersPanel } from './article-suppliers-panel';
import type { ArticleTermWrites } from './use-article-terms';

/** What the saved article carries, beside the form's possibly unsaved values. */
type SavedArticle = {
  unit: string;
  supplierId: string | null;
  supplierArticleNumber: string | null;
};

type ItemDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: ItemFormState;
  setForm: (form: ItemFormState) => void;
  categories: InventoryCategory[];
  suppliers: Array<{ id: string; name: string }>;
  locations: InventoryLocation[];
  /** The saved article of an edit, `null` for a new one. */
  savedArticle: SavedArticle | null;
  articleTerms: ArticleTermsPage;
  /** Whether this deployment offers a wholesaler with an OMD price service. */
  omdOffered: boolean;
  articleWrites: ArticleTermWrites;
  isSaving: boolean;
  error: string | null;
  onSave: () => void;
};

type ArticleTab = 'stammdaten' | 'lieferanten' | 'preise';

/** An article saved before the unit list may carry a unit outside it; a save needs one from the list. */
function unitFieldError(unit: string): string | undefined {
  if (isInventoryUnitCode(unit)) return undefined;
  return unit.trim()
    ? `„${unit}“ ist keine Einheit aus der Liste. Bitte wähle eine Einheit aus.`
    : 'Bitte wähle eine Einheit aus.';
}

/** The item form's errors, keyed by control id in visual order. */
function itemFieldErrors(form: ItemFormState, initialQuantity: number) {
  return {
    'inventory-item-name': form.name.trim() ? undefined : 'Bitte gib einen Namen ein.',
    'inventory-item-unit': unitFieldError(form.unit),
    'inventory-item-initial-location':
      !form.id && initialQuantity > 0 && !form.initialLocationId
        ? 'Wähle ein Lager für den Startbestand.'
        : undefined,
    ...getItemNumberFieldErrors(form),
  };
}

/** The article's master data, stock and barcode, saved with „Speichern“. */
function masterDataForm({
  form,
  setForm,
  categories,
  suppliers,
  locations,
  isSaving,
  error,
  onSave,
  attempted,
  onAttempt,
}: Pick<
  ItemDialogProps,
  'form' | 'setForm' | 'categories' | 'suppliers' | 'locations' | 'isSaving' | 'error' | 'onSave'
> & { attempted: boolean; onAttempt: () => void }): EmbeddedFormState {
  const initialQuantity = parseDecimalInput(form.initialQuantity);
  const fieldErrors = itemFieldErrors(form, initialQuantity);
  const shownErrors: Partial<typeof fieldErrors> = attempted ? fieldErrors : {};
  return {
    kind: 'ready',
    onSubmit: () => {
      onAttempt();
      if (focusFirstInvalidField(fieldErrors)) return;
      onSave();
    },
    submit: { label: 'Speichern', pending: isSaving },
    error,
    sections: [
      {
        ...(form.id ? {} : { title: 'Stammdaten' }),
        fields: (
          <ItemMasterDataFields
            form={form}
            setForm={setForm}
            categories={categories}
            nameError={shownErrors['inventory-item-name']}
            unitError={shownErrors['inventory-item-unit']}
          />
        ),
      },
      {
        title: 'Bestand & Kennzeichnung',
        fields: (
          <ItemStockFields
            form={form}
            setForm={setForm}
            locations={locations}
            initialQuantity={initialQuantity}
            initialLocationError={shownErrors['inventory-item-initial-location']}
            numberErrors={shownErrors}
          />
        ),
      },
      {
        title: form.id ? 'Hersteller & Abrechnung' : 'Lieferant & Preise',
        fields: (
          <ItemSupplierFields
            form={form}
            setForm={setForm}
            suppliers={suppliers}
            numberErrors={shownErrors}
          />
        ),
      },
      { title: 'Beschreibung & Notizen', fields: <ItemNotesFields form={form} setForm={setForm} /> },
    ],
  };
}

function useItemTabs(open: boolean) {
  const [attempted, setAttempted] = useState(false);
  const [tab, setTab] = useState<ArticleTab>('stammdaten');
  const [pricePending, setPricePending] = useState(false);
  // A reopened dialog starts on its first tab without the previous attempt's errors (adjust state on prop change).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setAttempted(false);
      setTab('stammdaten');
    }
  }
  return { attempted, setAttempted, tab, setTab, pricePending, setPricePending };
}

export function ItemDialog(props: ItemDialogProps) {
  const { open, onOpenChange, form, savedArticle, articleTerms, articleWrites, isSaving } = props;
  const { attempted, setAttempted, tab, setTab, pricePending, setPricePending } = useItemTabs(open);
  const omdDraft = useOmdDraftOnClose(onOpenChange);
  const close = () => omdDraft.close(false);
  const master = masterDataForm({
    ...props,
    attempted,
    onAttempt: () => setAttempted(true),
  });
  const fields = (
    <FormBody
      dialog={{
        secondaryAction: (
          <Button type="button" variant="ghost" size="dialog-action" disabled={isSaving} onClick={close}>
            Abbrechen
          </Button>
        ),
      }}
      state={master}
    />
  );
  // Each tab owns its actions. The supplier list must never submit either form.
  const pending = isSaving || pricePending;
  return (
    <Dialog open={open} onOpenChange={omdDraft.close} pending={pending}>
      <DialogContent data-pattern="dialog" size="3xl" workspace={Boolean(form.id && savedArticle)}>
        <DialogHeader data-pattern-region="header" className="text-left pr-8">
          <DialogTitle>{form.id ? 'Artikel bearbeiten' : 'Artikel anlegen'}</DialogTitle>
          <DialogDescription className={form.id ? 'max-md:sr-only' : undefined}>
            {form.id
              ? 'Stammdaten, Lieferanten mit Packungsgrößen und Preise mit ihrem Gültigkeitstag.'
              : 'Stammdaten, Lagerkennzahlen und Barcode für den Inventarartikel.'}
          </DialogDescription>
        </DialogHeader>
        <div data-pattern-region="body" className="flex min-h-0 flex-1 flex-col">
          {form.id && savedArticle ? (
            <Tabs
              value={tab}
              onValueChange={(next) => {
                if (pending) return;
                if (next === 'stammdaten' || next === 'lieferanten' || next === 'preise') setTab(next);
              }}
              className="min-h-0 flex-1 gap-4"
            >
              <TabsList>
                <TabsTrigger disabled={pending} value="stammdaten">
                  Stammdaten
                </TabsTrigger>
                <TabsTrigger disabled={pending} value="lieferanten">
                  Lieferanten
                </TabsTrigger>
                <TabsTrigger disabled={pending} value="preise">
                  Preise
                </TabsTrigger>
              </TabsList>
              <TabsContent value="stammdaten" className="flex min-h-0 flex-1 flex-col">
                {fields}
              </TabsContent>
              <ArticleTermsTabs
                itemId={form.id}
                savedArticle={savedArticle}
                articleTerms={articleTerms}
                omdOffered={props.omdOffered}
                writes={articleWrites}
                suppliers={props.suppliers}
                onClose={close}
                onPricePendingChange={setPricePending}
                onOmdDraftChange={omdDraft.track}
              />
            </Tabs>
          ) : (
            fields
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The „Lieferanten“ and „Preise“ tabs of a saved article; each change saves at once. */
function ArticleTermsTabs({
  itemId,
  savedArticle,
  articleTerms,
  omdOffered,
  writes,
  suppliers,
  onClose,
  onPricePendingChange,
  onOmdDraftChange,
}: {
  itemId: string;
  savedArticle: SavedArticle;
  articleTerms: ArticleTermsPage;
  omdOffered: boolean;
  writes: ArticleTermWrites;
  suppliers: Array<{ id: string; name: string }>;
  onClose: () => void;
  onPricePendingChange: (pending: boolean) => void;
  onOmdDraftChange: (importId: string | null) => void;
}) {
  const terms =
    articleTerms.status === 'loaded' ? (articleTerms.byItem[itemId] ?? { suppliers: [], prices: [] }) : null;
  const priceDate = articleTerms.status === 'loaded' ? articleTerms.priceDate : getBusinessTodayIso();
  // An article number the article carries without a supplier waits for its first reference.
  const orphanArticleNumber = savedArticle.supplierId === null ? savedArticle.supplierArticleNumber : null;
  return (
    <>
      <TabsContent value="lieferanten" className="flex min-h-0 flex-1 flex-col">
        <DialogBody className="py-2">
          <ArticleSuppliersPanel
            itemId={itemId}
            baseUnit={savedArticle.unit}
            references={terms?.suppliers ?? null}
            orphanArticleNumber={orphanArticleNumber}
            suppliers={suppliers}
            onSave={writes.saveSupplier}
            onRemove={writes.removeSupplier}
          />
        </DialogBody>
        <DialogFooter className="mt-7 border-t pt-4">
          <Button type="button" variant="ghost" size="dialog-action" onClick={onClose}>
            Schließen
          </Button>
        </DialogFooter>
      </TabsContent>
      <ArticlePricesPanel
        itemId={itemId}
        baseUnit={savedArticle.unit}
        prices={terms?.prices ?? null}
        // The wholesaler is asked under the preferred reference's article number; without one there is nothing to ask.
        canFetchOmd={
          omdOffered &&
          (terms?.suppliers ?? []).some(
            (reference) => reference.isPreferred && Boolean(reference.supplierArticleNumber?.trim()),
          )
        }
        priceDate={priceDate}
        onAdd={writes.addPrice}
        onClose={onClose}
        onPendingChange={onPricePendingChange}
        onOmdDraftChange={onOmdDraftChange}
      />
    </>
  );
}
