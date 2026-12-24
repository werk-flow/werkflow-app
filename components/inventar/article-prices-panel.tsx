'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/badge';
import { FormBody, FormPair } from '@/components/shared/form-body';
import { DatePicker } from '@/components/ui/date-picker';
import { TabsContent } from '@/components/ui/tabs';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { useFormDraft } from '@/hooks/use-form-draft';
import { usePendingTask } from '@/hooks/use-server-action';
import { useReportPending } from '@/hooks/use-report-pending';
import { describeFailure } from '@werkflow/copy/action-messages';
import type { ActionResult } from '@/lib/action-result';
import type { AddArticlePriceInput } from '@/lib/inventory/action-schemas';
import {
  ARTICLE_PRICE_ORIGIN_LABELS,
  PRICE_QUANTITIES,
  type ArticlePriceEntry,
  type ArticlePriceKind,
} from '@/lib/inventory/article-price-terms';
import type { PriceQuantity } from '@/lib/inventory/line-amount';
import { parseEuroCents } from '@/lib/price-catalog/money';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { formatGermanDate, parseIsoLocalDate, toLocalDateString } from '@/lib/utils';
import { ARTICLE_TERMS_FAILURE_MESSAGES } from './article-supplier-dialog';
import { OmdArticleFetch } from './omd-refresh-dialog';
import {
  ARTICLE_PRICE_STATE_LABELS,
  articlePriceState,
  formatArticlePrice,
  ARTICLE_PRICE_KIND_LABELS,
  unitShortLabelOrStored,
} from '@/lib/inventory/article-terms-format';
import { AMOUNT_KIND } from '@/lib/ui/amount-input';

type PriceForm = { kind: ArticlePriceKind; amount: string; priceQuantity: PriceQuantity; validFrom: string };
type EditPriceForm = (change: Partial<PriceForm>) => void;

const emptyPriceForm = (priceDate: string): PriceForm => ({
  kind: 'purchase',
  amount: '',
  priceQuantity: 1,
  validFrom: priceDate,
});

function priceFormErrors(form: PriceForm) {
  return {
    'article-price-amount':
      parseEuroCents(form.amount) === undefined || form.amount.trim() === ''
        ? 'Bitte gib einen gültigen Preis ein, zum Beispiel 12,50.'
        : undefined,
    'article-price-valid-from': form.validFrom ? undefined : 'Bitte wähle den Tag, ab dem der Preis gilt.',
  };
}

type ArticlePricesProps = {
  itemId: string;
  baseUnit: string;
  /** Every price of the article, or `null` when the read failed. */
  prices: ArticlePriceEntry[] | null;
  /** The Berlin day the prices were read for. */
  priceDate: string;
  /** Whether the wholesaler can be asked: an OMD service is offered and the article has a preferred article number. */
  canFetchOmd: boolean;
  onAdd: (input: AddArticlePriceInput) => Promise<ActionResult<{ priceId: string }> | null>;
  onClose: () => void;
  onPendingChange: (pending: boolean) => void;
  onOmdDraftChange: (importId: string | null) => void;
};

function useManualPrice({ itemId, baseUnit, priceDate, onAdd }: ArticlePricesProps) {
  const { draft: form, edit, saved } = useFormDraft(() => emptyPriceForm(priceDate));
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = usePendingTask();
  const errors = priceFormErrors(form);
  const shown: Partial<typeof errors> = attempted ? errors : {};

  const submit = () => {
    setAttempted(true);
    const amountCents = parseEuroCents(form.amount);
    if (focusFirstInvalidField(errors) || amountCents === null || amountCents === undefined) return;
    const sent = form;
    void run(async () => {
      setError(null);
      const result = await onAdd({
        itemId,
        unit: baseUnit,
        kind: sent.kind,
        amountCents,
        priceQuantity: sent.priceQuantity,
        validFrom: sent.validFrom,
      }).catch(() => null);
      if (!result?.success) {
        setError(
          describeFailure(
            result?.error ?? 'save_failed',
            ARTICLE_TERMS_FAILURE_MESSAGES,
            'Der Preis konnte nicht gespeichert werden.',
          ),
        );
        return;
      }
      setAttempted(false);
      saved(sent, emptyPriceForm(priceDate));
    });
  };

  return { form, edit, shown, submit, isPending, error };
}

/**
 * The prices of one article in the article dialog: today's purchase and sale
 * price with first day and source, every recorded price, and the form for a
 * new one. A recorded price never changes; a new price starts on its own day.
 */
export function ArticlePricesPanel(props: ArticlePricesProps) {
  const { itemId, baseUnit, prices, priceDate, canFetchOmd, onClose, onPendingChange, onOmdDraftChange } =
    props;
  const { form, edit, shown, submit, isPending, error } = useManualPrice(props);
  const [omdPending, setOmdPending] = useState(false);
  useReportPending(isPending || omdPending, onPendingChange);
  // The draft outlives the tab's controls, so changing tabs never clears a typed price.
  return (
    <TabsContent value="preise" className="flex min-h-0 flex-1 flex-col">
      <FormBody
        dialog={{
          secondaryAction: (
            <Button
              type="button"
              variant="ghost"
              size="dialog-action"
              disabled={isPending || omdPending}
              onClick={onClose}
            >
              Schließen
            </Button>
          ),
        }}
        state={{
          kind: 'ready',
          onSubmit: submit,
          error,
          submit: { label: 'Preis speichern', pending: isPending },
          sections: [
            ...(prices === null
              ? [{ fields: <RegionLoadError title="Die Preise des Artikels konnten nicht geladen werden" /> }]
              : [
                  { fields: <CurrentPrices prices={prices} /> },
                  { title: 'Preisverlauf', fields: <PriceHistory prices={prices} priceDate={priceDate} /> },
                ]),
            ...(canFetchOmd
              ? [
                  {
                    title: 'Preis beim Großhandel',
                    fields: (
                      <OmdArticleFetch
                        itemId={itemId}
                        onPendingChange={setOmdPending}
                        onDraftChange={onOmdDraftChange}
                      />
                    ),
                  },
                ]
              : []),
            {
              title: 'Neuer Preis',
              fields: <ArticleNewPriceSection form={form} edit={edit} errors={shown} baseUnit={baseUnit} />,
            },
          ],
        }}
      />
    </TabsContent>
  );
}

function PriceKindField({ form, edit }: { form: PriceForm; edit: EditPriceForm }) {
  return (
    <Field density="form" label="Art" htmlFor="article-price-kind">
      <Select
        value={form.kind}
        onValueChange={(value) => {
          if (value === 'purchase' || value === 'sale') edit({ kind: value });
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="purchase">{ARTICLE_PRICE_KIND_LABELS.purchase}</SelectItem>
          <SelectItem value="sale">{ARTICLE_PRICE_KIND_LABELS.sale}</SelectItem>
        </SelectContent>
      </Select>
    </Field>
  );
}

/** The base units one price is stated for: 1, 10, 100 or 1000. */
function PriceQuantityField({
  form,
  edit,
  baseUnit,
}: {
  form: PriceForm;
  edit: EditPriceForm;
  baseUnit: string;
}) {
  return (
    <Field
      density="form"
      label="Je"
      htmlFor="article-price-quantity"
      description="Großhändler nennen Kleinteile oft je 100 Stück."
    >
      <Select
        value={String(form.priceQuantity)}
        onValueChange={(value) => {
          const quantity = PRICE_QUANTITIES.find((candidate) => String(candidate) === value);
          if (quantity) edit({ priceQuantity: quantity });
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PRICE_QUANTITIES.map((quantity) => (
            <SelectItem key={quantity} value={String(quantity)}>
              {quantity} {unitShortLabelOrStored(baseUnit)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** The form section of the next price: kind, first day, amount and price quantity. */
function ArticleNewPriceSection({
  form,
  edit,
  errors,
  baseUnit,
}: {
  form: PriceForm;
  edit: EditPriceForm;
  errors: Partial<ReturnType<typeof priceFormErrors>>;
  baseUnit: string;
}) {
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Ein neuer Preis gilt ab seinem Tag. Frühere Preise bleiben, wie sie waren, und erfasster Verbrauch
        behält seinen Einkaufspreis.
      </p>
      <FormPair>
        <PriceKindField form={form} edit={edit} />
        <Field
          density="form"
          label="Gültig ab"
          htmlFor="article-price-valid-from"
          required
          error={errors['article-price-valid-from']}
        >
          <DatePicker
            id="article-price-valid-from"
            ariaLabel="Gültig ab"
            value={parseIsoLocalDate(form.validFrom)}
            onChange={(date) => edit({ validFrom: date ? toLocalDateString(date) : '' })}
          />
        </Field>
      </FormPair>
      <FormPair>
        <Field
          density="form"
          label="Betrag netto"
          htmlFor="article-price-amount"
          required
          error={errors['article-price-amount']}
        >
          <Input
            kind={AMOUNT_KIND}
            placeholder="0,00"
            value={form.amount}
            onChange={(event) => edit({ amount: event.target.value })}
          />
        </Field>
        <PriceQuantityField form={form} edit={edit} baseUnit={baseUnit} />
      </FormPair>
    </>
  );
}

/** Today's purchase and sale price, each with its first day and source. */
function CurrentPrices({ prices }: { prices: ArticlePriceEntry[] }) {
  return (
    <section aria-label="Aktuelle Preise" className="divide-y">
      {(['purchase', 'sale'] as const).map((kind) => {
        const current = prices.find((price) => price.kind === kind && price.isCurrent);
        return (
          <div key={kind} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
            <p className="text-sm font-medium">{ARTICLE_PRICE_KIND_LABELS[kind]}</p>
            {current ? (
              <div className="text-right">
                <p className="text-base font-semibold tabular-nums">
                  {formatArticlePrice(current.amountCents, current.priceQuantity, current.unit)}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  Gilt seit {formatGermanDate(current.validFrom)} ·{' '}
                  {ARTICLE_PRICE_ORIGIN_LABELS[current.origin]}
                </p>
              </div>
            ) : (
              <EmptyState
                size="compact"
                title="Kein Preis für heute."
                reason="Kein erfasster Preis gilt an diesem Tag."
                nextStep="Erfasse unten einen Preis ab heute."
              />
            )}
          </div>
        );
      })}
    </section>
  );
}

/** Every recorded price, latest first day first; rows on phones, a table on wide screens. */
function PriceHistory({ prices, priceDate }: { prices: ArticlePriceEntry[]; priceDate: string }) {
  const rows = prices.map((price) => ({ price, state: articlePriceState(price, priceDate) }));
  return rows.length === 0 ? (
    <EmptyState
      size="compact"
      title="Noch kein Preis erfasst."
      reason="Ohne Preis kommt der Artikel mit 0 € in Angebote."
      nextStep="Erfasse unten den ersten Einkaufs- oder Verkaufspreis."
    />
  ) : (
    <>
      <ul className="divide-y md:hidden">
        {rows.map(({ price, state }) => (
          <li key={price.id} className="space-y-0.5 py-2.5">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm font-medium">{ARTICLE_PRICE_KIND_LABELS[price.kind]}</p>
              <StatusPill domain="articlePrice" state={state}>
                {ARTICLE_PRICE_STATE_LABELS[state]}
              </StatusPill>
            </div>
            <p className="text-sm tabular-nums">
              {formatArticlePrice(price.amountCents, price.priceQuantity, price.unit)}
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              ab {formatGermanDate(price.validFrom)} · {ARTICLE_PRICE_ORIGIN_LABELS[price.origin]} · erfasst
              am {formatGermanDate(price.recordedAt)}
            </p>
          </li>
        ))}
      </ul>
      <div className="hidden md:block">
        <Table scrollLabel="Preisverlauf">
          <TableHeader>
            <TableRow>
              <TableHead>Art</TableHead>
              <TableHead numeric>Preis</TableHead>
              <TableHead>Gültig ab</TableHead>
              <TableHead>Quelle</TableHead>
              <TableHead>Erfasst am</TableHead>
              <TableHead>Stand</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ price, state }) => (
              <TableRow key={price.id}>
                <TableCell>{ARTICLE_PRICE_KIND_LABELS[price.kind]}</TableCell>
                <TableCell numeric>
                  {formatArticlePrice(price.amountCents, price.priceQuantity, price.unit)}
                </TableCell>
                <TableCell className="tabular-nums">{formatGermanDate(price.validFrom)}</TableCell>
                <TableCell>{ARTICLE_PRICE_ORIGIN_LABELS[price.origin]}</TableCell>
                <TableCell className="tabular-nums text-muted-foreground">
                  {formatGermanDate(price.recordedAt)}
                </TableCell>
                <TableCell>
                  <StatusPill domain="articlePrice" state={state}>
                    {ARTICLE_PRICE_STATE_LABELS[state]}
                  </StatusPill>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
