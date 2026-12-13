'use client';

import { useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { Badge } from '@/components/ui/badge';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { Input } from '@/components/ui/input';
import { SearchInput } from '@/components/ui/search-input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { untilPageLeaves, usePendingTask, useServerAction } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import type { StockCount, StockCountLine } from '@/lib/inventory/stock-count';
import {
  discardInventoryStockCount,
  reviewInventoryStockCount,
  addInventoryStockCountArticle,
} from '@/lib/inventory/stock-count-actions';
import {
  formatInventoryQuantity,
  getInventoryUnitLabel,
  INVENTORY_LOCATION_TYPE_LABELS,
} from '@/lib/inventory/types';
import { formatDecimalDe } from '@/lib/ui/decimal';
import { filterByQuery } from '@/lib/ui/search';
import { BookedCount, CountReview, describeCountFailure } from './stock-count-results';
import { countInputId, useStockCountDrafts } from './use-stock-count-drafts';

/**
 * A count of one Lager or vehicle: enter counted quantities, check the
 * differences, then book them in one step. A booked count shows its result.
 */
export function StockCountView({ count }: { count: StockCount }) {
  useRealtimeRouterRefresh({ tables: ['inventory_stock_counts', 'inventory_stock_levels'] });
  const [step, setStep] = useState<'count' | 'review'>('count');
  const [changedItemIds, setChangedItemIds] = useState<readonly string[]>([]);
  // The revision this screen reviewed: a booking names it, and another one in the props asks for a new review.
  const [reviewedRevision, setReviewedRevision] = useState<number | null>(null);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold wrap-anywhere">{count.locationName}</h2>
          <p className="text-sm text-muted-foreground">
            {INVENTORY_LOCATION_TYPE_LABELS[count.locationType]}
          </p>
        </div>
        <Badge variant={count.status === 'booked' ? 'success' : 'secondary'}>
          {count.status === 'booked' ? 'Gebucht' : 'Offen'}
        </Badge>
      </div>
      {count.status === 'booked' ? (
        <BookedCount count={count} />
      ) : step === 'review' ? (
        <CountReview
          count={count}
          reviewedRevision={reviewedRevision}
          onReviewed={setReviewedRevision}
          changedItemIds={changedItemIds}
          onChanged={setChangedItemIds}
          onBack={() => setStep('count')}
        />
      ) : (
        <CountEntry
          count={count}
          onReviewed={(revision) => {
            setReviewedRevision(revision);
            setChangedItemIds([]);
            setStep('review');
          }}
        />
      )}
    </div>
  );
}

/** No line yet, so the first count sets the opening stock; or a search without a match. */
function CountLinesEmpty({ hasLines, onClearSearch }: { hasLines: boolean; onClearSearch: () => void }) {
  return hasLines ? (
    <EmptyState
      size="compact"
      title="Keine Artikel gefunden."
      reason="Zu deiner Suche passt kein Artikel dieser Zählung."
      resetLabel="Suche leeren"
      onReset={onClearSearch}
    />
  ) : (
    <EmptyState
      size="compact"
      title="Noch keine Artikel in diesem Lager."
      reason="Die erste Zählung ist der Anfangsbestand."
      nextStep="Füge die Artikel hinzu, die du hier zählst."
    />
  );
}

function CountEntry({ count, onReviewed }: { count: StockCount; onReviewed: (revision: number) => void }) {
  const settle = useSettleOnChange(count);
  const busy = useBusyIds();
  const [search, setSearch] = useState('');
  const [reviewActionError, setReviewActionError] = useState<string | null>(null);
  const review = usePendingTask();
  const drafts = useStockCountDrafts(count.id, busy, settle, describeCountFailure);
  // A draft whose row the server no longer lists stays on screen until it is saved or cleared.
  const lines = [...count.lines, ...drafts.unlisted(count.lines)];
  const shown = filterByQuery(lines, search, (line) => `${line.name} ${line.sku ?? ''}`);

  // Every typed quantity is saved first, so the review shows what the screen shows.
  const startReview = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    void review.run(async () => {
      setReviewActionError(null);
      const failed = await drafts.settleAll();
      if (Object.keys(failed).length > 0) {
        // A field the search hides comes back before it takes the focus.
        flushSync(() => setSearch(''));
        // Drafts settle in edit order; focus follows the rendered rows.
        for (const control of form.elements) {
          if (control instanceof HTMLInputElement && failed[control.id]) {
            control.focus();
            break;
          }
        }
        setReviewActionError('Prüfe zuerst die markierten Mengen. Sie sind noch nicht gespeichert.');
        return;
      }
      const since = settle.markChange();
      const result = await reviewInventoryStockCount({ countId: count.id }).catch(() => null);
      if (!result?.success) {
        setReviewActionError(describeCountFailure(result?.error ?? ''));
        return;
      }
      if (await settle.confirmChange(since)) onReviewed(result.revision);
    });
  };

  return (
    <section className="space-y-4" aria-labelledby="stock-count-entry">
      <h3 id="stock-count-entry" className="sr-only">
        Zählen
      </h3>
      <CountToolbar count={count} search={search} onSearch={setSearch} />
      {/* Enter in a quantity field checks the differences, as the button does. */}
      <form onSubmit={startReview} className="space-y-4" aria-label="Gezählte Mengen">
        {shown.length === 0 ? (
          <CountLinesEmpty hasLines={lines.length > 0} onClearSearch={() => setSearch('')} />
        ) : (
          <ul className="divide-y rounded-lg border">
            {shown.map((line) => (
              <CountLineRow
                key={line.itemId}
                line={line}
                readOnly={review.isPending}
                saving={busy.isBusy(line.itemId)}
                draft={drafts.draftOf(line.itemId)}
                unit={drafts.unitOf(line)}
                error={drafts.errorOf(line.itemId)}
                onEdit={(text) => drafts.edit(line, text)}
                onSave={() => void drafts.save(line.itemId)}
                onDiscard={() => drafts.discard(line.itemId)}
              />
            ))}
          </ul>
        )}
        <ErrorText>{reviewActionError}</ErrorText>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" pending={review.isPending}>
            Differenzen prüfen
          </Button>
          <DiscardCount countId={count.id} />
        </div>
      </form>
    </section>
  );
}

/**
 * One article of the count: its counted quantity saves when the field loses
 * focus; an empty field is „nicht gezählt“.
 */
function CountLineRow({
  line,
  unit,
  readOnly,
  saving,
  draft,
  error,
  onEdit,
  onSave,
  onDiscard,
}: {
  line: StockCountLine;
  /** The unit the field counts in: the draft's when one is open. */
  unit: string;
  readOnly: boolean;
  saving: boolean;
  draft: string | undefined;
  error: string | null;
  onEdit: (text: string) => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const inputId = countInputId(line.itemId);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3">
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-medium wrap-anywhere">{line.name}</p>
        <p className="text-sm text-muted-foreground">
          {line.sku ? `${line.sku} · ` : ''}
          Bestand {formatInventoryQuantity(line.onHand, line.unit, 3)}
          {line.counted === null && !saving ? ' · nicht gezählt' : ''}
        </p>
      </div>
      <Field label="Gezählte Menge" hideLabel htmlFor={inputId} error={error}>
        <div className="flex items-center gap-2">
          <Input
            id={inputId}
            aria-label={`${line.name}: gezählte Menge`}
            inputMode="decimal"
            enterKeyHint="done"
            readOnly={readOnly}
            autoComplete="off"
            className="h-12 w-28 text-right text-lg tabular-nums"
            placeholder="–"
            value={draft ?? (line.counted === null ? '' : formatDecimalDe(line.counted, 3))}
            onChange={(event) => onEdit(event.target.value)}
            onBlur={onSave}
          />
          <span className="w-16 text-sm text-muted-foreground">{getInventoryUnitLabel(unit)}</span>
          <InlinePending active={saving} keepSpace />
        </div>
      </Field>
      {error && draft !== undefined ? (
        <Button type="button" variant="link" size="sm" onClick={onDiscard}>
          Eingabe verwerfen
        </Button>
      ) : null}
    </li>
  );
}

/** The search over the count's articles and „Artikel hinzufügen“. */
function CountToolbar({
  count,
  search,
  onSearch,
}: {
  count: StockCount;
  search: string;
  onSearch: (search: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-end">
      <SearchInput
        aria-label="Artikel in der Zählung suchen"
        placeholder="Artikel suchen …"
        value={search}
        onValueChange={onSearch}
      />
      <AddArticle count={count} />
    </div>
  );
}

/** „Artikel hinzufügen“: any active article joins the count as „nicht gezählt“. */
function AddArticle({ count }: { count: StockCount }) {
  const options = useJobEntityOptions({ kind: 'inventory-items' }, []);
  const settle = useSettleOnChange(count);
  const [error, setError] = useState<string | null>(null);
  const add = useServerAction(async (itemId: string) => {
    const since = settle.markChange();
    const result = await addInventoryStockCountArticle({ countId: count.id, itemId }).catch(() => null);
    if (result?.success) await settle(since);
    return result;
  });
  return (
    <Field label="Artikel hinzufügen" htmlFor="stock-count-add">
      <div className="flex items-center gap-2">
        <SearchableSelect
          id="stock-count-add"
          value=""
          onChange={(itemId) => {
            if (!itemId) return;
            setError(null);
            if (count.lines.some((line) => line.itemId === itemId)) return;
            void add.run(itemId).then((result) => {
              if (!result?.success) setError(describeCountFailure(result?.error ?? ''));
            });
          }}
          options={options.options}
          onSearchChange={options.onSearchChange}
          loading={options.loading}
          loadFailure={options.loadFailure}
          onLoadMore={options.onLoadMore}
          disabled={add.isPending}
          placeholder="Artikel suchen …"
          searchPlaceholder="Name oder Artikelnummer …"
          emptyMessage="Keine Artikel gefunden"
        />
        <InlinePending active={add.isPending} label="Artikel wird hinzugefügt" />
      </div>
      <ErrorText>{error}</ErrorText>
    </Field>
  );
}

/** „Zählung verwerfen“, also offered when the count cannot be shown. */
export function DiscardCount({ countId }: { countId: string }) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const discard = useServerAction(discardInventoryStockCount);
  return (
    <ConfirmActionDialog
      trigger={
        <Button type="button" variant="outline" className="gap-2">
          <Trash2 className="size-4" />
          Zählung verwerfen
        </Button>
      }
      title="Zählung verwerfen?"
      description={
        <p>Alle gezählten Mengen dieser Zählung gehen verloren. Der Bestand bleibt, wie er ist.</p>
      }
      confirmLabel="Verwerfen"
      variant="destructive"
      onConfirm={async () => {
        const result = await discard.run({ countId }).catch(() => null);
        if (!result?.success) return describeCountFailure(result?.error ?? '');
        showBanner({ variant: 'success', message: 'Die Zählung wurde verworfen.' });
        router.push('/inventar?tab=locations');
        return untilPageLeaves();
      }}
    />
  );
}
