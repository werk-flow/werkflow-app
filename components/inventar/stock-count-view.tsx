'use client';

import { useState } from 'react';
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
import { untilPageLeaves, useServerAction } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import type { StockCount, StockCountLine } from '@/lib/inventory/stock-count';
import {
  discardInventoryStockCount,
  reviewInventoryStockCount,
  saveInventoryStockCountLine,
} from '@/lib/inventory/stock-count-actions';
import {
  formatInventoryQuantity,
  getInventoryUnitLabel,
  INVENTORY_LOCATION_TYPE_LABELS,
} from '@/lib/inventory/types';
import { formatDecimalDe, parseBoundedDecimalInput } from '@/lib/ui/decimal';
import { filterByQuery } from '@/lib/ui/search';
import { BookedCount, CountReview, describeCountFailure } from './stock-count-results';

/**
 * A count of one Lager or vehicle: enter counted quantities, check the
 * differences, then book them in one step. A booked count shows its result.
 */
export function StockCountView({ count }: { count: StockCount }) {
  useRealtimeRouterRefresh({ tables: ['inventory_stock_counts', 'inventory_stock_levels'] });
  const [step, setStep] = useState<'count' | 'review'>('count');
  const [changedItemIds, setChangedItemIds] = useState<readonly string[]>([]);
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
          changedItemIds={changedItemIds}
          onChanged={setChangedItemIds}
          onBack={() => setStep('count')}
        />
      ) : (
        <CountEntry
          count={count}
          onReviewed={() => {
            setChangedItemIds([]);
            setStep('review');
          }}
        />
      )}
    </div>
  );
}

function CountEntry({ count, onReviewed }: { count: StockCount; onReviewed: () => void }) {
  const settle = useSettleOnChange(count);
  const busy = useBusyIds();
  const [search, setSearch] = useState('');
  const [reviewActionError, setReviewActionError] = useState<string | null>(null);
  const review = useServerAction(reviewInventoryStockCount);
  const shown = filterByQuery(count.lines, search, (line) => `${line.name} ${line.sku ?? ''}`);

  async function startReview() {
    setReviewActionError(null);
    const since = settle.markChange();
    const result = await review.run({ countId: count.id }).catch(() => null);
    if (!result?.success) {
      setReviewActionError(describeCountFailure(result?.error ?? ''));
      return;
    }
    if (await settle.confirmChange(since)) onReviewed();
  }

  return (
    <section className="space-y-4" aria-labelledby="stock-count-entry">
      <h3 id="stock-count-entry" className="sr-only">
        Zählen
      </h3>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-end">
        <SearchInput
          aria-label="Artikel in der Zählung suchen"
          placeholder="Artikel suchen …"
          value={search}
          onValueChange={setSearch}
        />
        <AddArticle count={count} />
      </div>
      {count.lines.length === 0 ? (
        <EmptyState
          size="compact"
          title="Noch keine Artikel in diesem Lager."
          description="Füge die Artikel hinzu, die du hier zählst. Die erste Zählung ist der Anfangsbestand."
        />
      ) : shown.length === 0 ? (
        <EmptyState size="compact" title="Keine Artikel gefunden." description="Ändere die Suche." />
      ) : (
        <ul className="divide-y rounded-lg border">
          {shown.map((line) => (
            <CountLineRow key={line.itemId} countId={count.id} line={line} busy={busy} settle={settle} />
          ))}
        </ul>
      )}
      <ErrorText>{reviewActionError}</ErrorText>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void startReview()} pending={review.isPending} disabled={busy.anyBusy}>
          Differenzen prüfen
        </Button>
        <DiscardCount countId={count.id} />
      </div>
    </section>
  );
}

/**
 * One article of the count: its counted quantity saves when the field loses
 * focus; an empty field is „nicht gezählt“.
 */
function CountLineRow({
  countId,
  line,
  busy,
  settle,
}: {
  countId: string;
  line: StockCountLine;
  busy: ReturnType<typeof useBusyIds>;
  settle: ReturnType<typeof useSettleOnChange>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputId = `stock-count-${line.itemId}`;
  const saving = busy.isBusy(line.itemId);

  async function save() {
    if (draft === null) return;
    const counted = parseBoundedDecimalInput(draft, 3);
    if (counted === undefined) {
      setError('Bitte gib eine Menge ab 0 ein, z. B. 12,5.');
      return;
    }
    setError(null);
    if (counted === line.counted) {
      setDraft(null);
      return;
    }
    const since = settle.markChange();
    const result = await busy.run(line.itemId, async () => {
      const answer = await saveInventoryStockCountLine({ countId, itemId: line.itemId, counted }).catch(
        () => null,
      );
      if (answer?.success) await settle(since);
      return answer;
    });
    if (!result?.success) setError(describeCountFailure(result?.error ?? ''));
    else setDraft(null);
  }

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
      <Field label={`${line.name}: gezählte Menge`} hideLabel htmlFor={inputId} error={error}>
        <div className="flex items-center gap-2">
          <Input
            id={inputId}
            inputMode="decimal"
            enterKeyHint="next"
            autoComplete="off"
            className="h-12 w-28 text-right text-lg tabular-nums"
            placeholder="–"
            value={draft ?? (line.counted === null ? '' : formatDecimalDe(line.counted, 3))}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => void save()}
          />
          <span className="w-16 text-sm text-muted-foreground">{getInventoryUnitLabel(line.unit)}</span>
          <InlinePending active={saving} keepSpace />
        </div>
      </Field>
    </li>
  );
}

/** „Artikel hinzufügen“: any active article joins the count as „nicht gezählt“. */
function AddArticle({ count }: { count: StockCount }) {
  const options = useJobEntityOptions({ kind: 'inventory-items' }, []);
  const settle = useSettleOnChange(count);
  const [error, setError] = useState<string | null>(null);
  const add = useServerAction(async (itemId: string) => {
    const since = settle.markChange();
    const result = await saveInventoryStockCountLine({ countId: count.id, itemId, counted: null }).catch(
      () => null,
    );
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

function DiscardCount({ countId }: { countId: string }) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const discard = useServerAction(discardInventoryStockCount);
  return (
    <ConfirmActionDialog
      trigger={
        <Button variant="outline" className="gap-2">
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
