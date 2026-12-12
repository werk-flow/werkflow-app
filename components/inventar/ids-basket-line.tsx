'use client';

import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { formatEuroCents, formatQuantity } from '@/lib/document-rendering/format';
import { IDS_BASKET_CHOICES, type IdsBasketChoice, type IdsBasketLineView } from '@/lib/ids/basket-schemas';
import { parseIdsDecimal, scaledIdsDecimal } from '@/lib/ids/ids-decimal';
import { getInventoryUnitLabel } from '@/lib/inventory/types';

// One line of the IDS basket takeover (ids-basket-takeover.tsx): the shop's
// line as received, its price beside the article's, and the office's decision.

/** One line's decision on the screen: the picked article for „Artikel wählen“. */
export type LineDecision = {
  choice: IdsBasketChoice;
  article: { id: string; name: string; unit: string } | null;
};

export const choiceId = (position: number) => `ids-basket-choice-${position}`;
export const articleId = (position: number) => `ids-basket-article-${position}`;

/** „50 Meter“, the shop's quantity at the three places an order line keeps. */
function shopQuantityLabel(view: IdsBasketLineView): string {
  const decimal = parseIdsDecimal(view.line.quantity);
  if (!decimal) return `${view.line.quantity} ${view.unitLabel}`;
  const thousandths = scaledIdsDecimal(decimal, 3);
  const whole = thousandths / BigInt(1000);
  const fraction = (thousandths % BigInt(1000)).toString().padStart(3, '0');
  return `${formatQuantity(`${whole}.${fraction}`)} ${view.unitLabel}`;
}

/** „je m“ or „je 10 m“, in the line's own unit. */
function perLabel(view: IdsBasketLineView, priceQuantity: number): string {
  const unit = view.unit ? getInventoryUnitLabel(view.unit) : view.unitLabel;
  return priceQuantity === 1 ? `je ${unit}` : `je ${priceQuantity} ${unit}`;
}

/** Whether the decision keeps the proposed article, the one the comparison's price belongs to. */
function keepsProposal(view: IdsBasketLineView, decision: LineDecision): boolean {
  const { proposal } = view;
  if (decision.choice === proposal.choice) return true;
  return decision.choice === 'item' && 'article' in proposal && decision.article?.id === proposal.article.id;
}

/** „Shop 4,27 € je Meter · Artikel 4,00 € je Meter (+6,8 %)“, or null without a shop price. */
function shopPriceLabel(view: IdsBasketLineView, decision: LineDecision): string | null {
  if (!view.shopPrice) return null;
  const per = perLabel(view, view.shopPrice.priceQuantity);
  const shop = `Shop ${formatEuroCents(view.shopPrice.cents)} ${per}`;
  if (!view.comparison || !keepsProposal(view, decision)) return shop;
  const { articleCents, differencePermille } = view.comparison;
  const difference =
    differencePermille === null
      ? ''
      : ` (${differencePermille > 0 ? '+' : ''}${(differencePermille / 10).toLocaleString('de-DE', {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })} %)`;
  return `${shop} · Artikel ${formatEuroCents(articleCents)} ${per}${difference}`;
}

/** The option text of a choice for this line. */
function choiceLabel(view: IdsBasketLineView, choice: IdsBasketChoice): string {
  const { proposal } = view;
  if (choice === 'reference' && proposal.choice === 'reference')
    return `${proposal.article.name} (über Lieferanten-Nr.)`;
  if (choice === 'gtin' && proposal.choice === 'gtin') return `${proposal.article.name} (über EAN)`;
  if (choice === 'catalog' && proposal.choice === 'catalog')
    return `${proposal.catalogArticle.name} (aus dem Großhandelskatalog)`;
  if (choice === 'item') return 'Artikel wählen';
  if (choice === 'without_article') return 'Ohne Artikel übernehmen';
  return 'Nicht übernehmen';
}

/** Whether the line offers this choice: its proposal, another article, without one where allowed, or none. */
function offers(view: IdsBasketLineView, choice: IdsBasketChoice): boolean {
  if (choice === 'reference' || choice === 'gtin' || choice === 'catalog')
    return view.proposal.choice === choice;
  if (choice === 'without_article') return view.withoutArticleAllowed;
  return true;
}

export function BasketLine({
  view,
  decision,
  disabled,
  choiceError,
  articleError,
  onChange,
}: {
  view: IdsBasketLineView;
  decision: LineDecision;
  disabled: boolean;
  choiceError: string | undefined;
  articleError: string | undefined;
  onChange: (next: LineDecision) => void;
}) {
  const { line, position } = view;
  const price = shopPriceLabel(view, decision);
  const title = line.shortText ?? line.articleNumber;
  return (
    <li>
      <Card className="gap-3 p-3 sm:p-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
          <div className="min-w-0 wrap-anywhere">
            <p className="text-sm font-medium">
              {position}. {title}
            </p>
            <p className="text-xs text-muted-foreground">Art.-Nr. {line.articleNumber}</p>
          </div>
          <p className="shrink-0 text-sm font-medium tabular-nums">{shopQuantityLabel(view)}</p>
        </div>
        {price && <p className="text-xs text-muted-foreground">{price}</p>}
        {line.hasRawMaterialSurcharge && (
          <p className="text-xs text-muted-foreground">Enthält Metallzuschlag laut Großhandel</p>
        )}
        {line.notice && <p className="text-xs wrap-anywhere">Hinweis vom Shop: {line.notice}</p>}
        {line.technicalClarification && (
          <p className="text-xs text-muted-foreground">Der Shop meldet technischen Klärungsbedarf.</p>
        )}
        {line.errorCode !== null && (
          <p className="text-xs text-destructive-text wrap-anywhere">
            Der Shop konnte diese Position nicht auflösen{line.errorText ? `: ${line.errorText}` : '.'}
          </p>
        )}
        <Field label={`Übernahme von Position ${position}`} htmlFor={choiceId(position)} error={choiceError}>
          <Select
            value={decision.choice}
            disabled={disabled}
            onValueChange={(choice) => {
              const next = IDS_BASKET_CHOICES.find((option) => option === choice && offers(view, option));
              if (next) onChange({ choice: next, article: next === 'item' ? decision.article : null });
            }}
          >
            <SelectTrigger id={choiceId(position)}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {IDS_BASKET_CHOICES.filter((choice) => offers(view, choice)).map((choice) => (
                <SelectItem key={choice} value={choice}>
                  {choiceLabel(view, choice)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {decision.choice === 'item' && (
          <ArticlePicker
            position={position}
            article={decision.article}
            disabled={disabled}
            error={articleError}
            onPick={(article) => onChange({ choice: 'item', article })}
          />
        )}
      </Card>
    </li>
  );
}

function ArticlePicker({
  position,
  article,
  disabled,
  error,
  onPick,
}: {
  position: number;
  article: LineDecision['article'];
  disabled: boolean;
  error: string | undefined;
  onPick: (article: NonNullable<LineDecision['article']>) => void;
}) {
  const articles = useJobEntityOptions({ kind: 'inventory-items' }, []);
  const options =
    article && !articles.options.some((option) => option.value === article.id)
      ? [{ value: article.id, label: article.name, unit: article.unit }, ...articles.options]
      : articles.options;
  return (
    <Field label={`Artikel für Position ${position}`} htmlFor={articleId(position)} required error={error}>
      <SearchableSelect
        id={articleId(position)}
        disabled={disabled}
        value={article?.id ?? ''}
        onChange={(value) => {
          const option = options.find((candidate) => candidate.value === value);
          if (option) onPick({ id: option.value, name: option.label, unit: option.unit ?? '' });
        }}
        options={options}
        onSearchChange={articles.onSearchChange}
        loading={articles.loading}
        loadFailure={articles.loadFailure}
        onLoadMore={articles.onLoadMore}
        placeholder="Artikel suchen…"
        searchPlaceholder="Name, SKU oder Barcode…"
        emptyMessage="Kein Artikel gefunden"
      />
    </Field>
  );
}
