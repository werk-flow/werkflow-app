'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useRouter } from 'next/navigation';
import { ClipboardCheck, Trash2 } from 'lucide-react';

import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { FormPair } from '@/components/shared/form-layout';
import { QuantityRow } from '@/components/shared/quantity-row';
import type { RecordStep } from '@/components/shared/record-groups';
import { RecordBody } from '@/components/shared/record-rows';
import { useConfirmationClick, type ConfirmationClick } from '@/components/shared/use-confirmation-click';
import { useBanner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { SearchInput } from '@/components/ui/search-input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { untilPageLeaves, usePendingTask, useServerAction } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { COUNT_ENTRY } from '@/lib/inventory/stock-count-crumb';
import type { StockCount, StockCountLine } from '@/lib/inventory/stock-count';
import {
  discardInventoryStockCount,
  reviewInventoryStockCount,
  addInventoryStockCountArticle,
} from '@/lib/inventory/stock-count-actions';
import { formatInventoryQuantity, getInventoryUnitLabel } from '@/lib/inventory/types';
import { formatDecimalDe } from '@/lib/ui/decimal';
import { filterByQuery } from '@/lib/ui/search';
import { CountRecord } from './stock-count-record';
import { BookedCount, CountReview, describeCountFailure } from './stock-count-results';
import { countInputId, useStockCountDrafts } from './use-stock-count-drafts';

const COUNT_FORM_ID = 'stock-count-form';

/**
 * A count of one Lager or vehicle: enter counted quantities, check the
 * differences, then book them in one step. A booked count shows its result.
 */
export function StockCountView({ count }: { count: StockCount }) {
  useRealtimeRouterRefresh({ tables: ['inventory_stock_counts', 'inventory_stock_levels'] });
  const guard = useConfirmationClick({ replacesButton: true });
  const [step, setStep] = useState<'count' | 'review'>('count');
  const [changedItemIds, setChangedItemIds] = useState<readonly string[]>([]);
  // The revision this screen reviewed: a booking names it, and another one in the props asks for a new review.
  const [reviewedRevision, setReviewedRevision] = useState<number | null>(null);
  // Each step draws its own record, so the page starts at its top again.
  if (count.status === 'booked') return <BookedCount count={count} />;
  return step === 'review' ? (
    <CountReview
      guard={guard}
      count={count}
      reviewedRevision={reviewedRevision}
      onReviewed={setReviewedRevision}
      changedItemIds={changedItemIds}
      onChanged={setChangedItemIds}
      onBack={() => setStep('count')}
    />
  ) : (
    <CountEntry
      guard={guard}
      count={count}
      onReviewed={(revision) => {
        setReviewedRevision(revision);
        setChangedItemIds([]);
        setStep('review');
      }}
    />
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

/** Saves every typed quantity first, so the review shows what the screen shows, then takes the review's revision. */
function useStartReview(
  count: StockCount,
  drafts: ReturnType<typeof useStockCountDrafts>,
  settle: ReturnType<typeof useSettleOnChange>,
  showEveryRow: () => void,
  onReviewed: (revision: number) => void,
) {
  const [error, setError] = useState<string | null>(null);
  const review = usePendingTask();
  const start = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    void review.run(async () => {
      setError(null);
      const failed = await drafts.settleAll();
      if (Object.keys(failed).length > 0) {
        // A field the search hides comes back before it takes the focus.
        flushSync(showEveryRow);
        // Drafts settle in edit order; focus follows the rendered rows.
        for (const control of form.elements) {
          if (control instanceof HTMLInputElement && failed[control.id]) {
            control.focus();
            break;
          }
        }
        setError('Prüfe zuerst die markierten Mengen. Sie sind noch nicht gespeichert.');
        return;
      }
      const since = settle.markChange();
      const result = await reviewInventoryStockCount({ countId: count.id }).catch(() => null);
      if (!result?.success) {
        setError(describeCountFailure(result?.error ?? ''));
        return;
      }
      if (await settle.confirmChange(since)) onReviewed(result.revision);
    });
  };
  return { start, error, isPending: review.isPending };
}

/** Counting comes first; once every article has its quantity, the check does. The form is the button's own. */
function entryStep(
  count: StockCount,
  review: { error: string | null; isPending: boolean },
  onDiscard: () => void,
  guard: ConfirmationClick,
): RecordStep {
  const complete = count.lines.length > 0 && count.lines.every((line) => line.counted !== null);
  return {
    title: complete ? 'Nächster Schritt: Differenzen prüfen' : COUNT_ENTRY.title,
    detail: COUNT_ENTRY.detail,
    action: {
      form: COUNT_FORM_ID,
      confirmation: guard(false),
      label: 'Differenzen prüfen',
      icon: ClipboardCheck,
      pending: review.isPending,
    },
    secondary: [{ id: 'verwerfen', label: 'Zählung verwerfen', icon: Trash2, onClick: onDiscard }],
    docked: true,
    ...(review.error && { feedback: <ErrorText>{review.error}</ErrorText> }),
  };
}

function CountEntry({
  count,
  onReviewed,
  guard,
}: {
  guard: ConfirmationClick;
  count: StockCount;
  onReviewed: (revision: number) => void;
}) {
  const settle = useSettleOnChange(count);
  const busy = useBusyIds();
  const [search, setSearch] = useState('');
  const [discarding, setDiscarding] = useState(false);
  const drafts = useStockCountDrafts(count.id, busy, settle, describeCountFailure);
  const review = useStartReview(count, drafts, settle, () => setSearch(''), onReviewed);
  // A draft whose row the server no longer lists stays on screen until it is saved or cleared.
  const lines = [...count.lines, ...drafts.unlisted(count.lines)];
  const shown = filterByQuery(lines, search, (line) => `${line.name} ${line.sku ?? ''}`);

  return (
    <>
      <CountRecord
        count={count}
        next={entryStep(count, review, () => setDiscarding(true), guard)}
        section={{
          title: 'Artikel',
          count: lines.length,
          content: (
            <RecordBody>
              <FormPair>
                <Field density="form" label="Artikel in der Zählung suchen" htmlFor="stock-count-search">
                  <SearchInput
                    id="stock-count-search"
                    placeholder="Name oder Artikelnummer …"
                    value={search}
                    onValueChange={setSearch}
                  />
                </Field>
                <AddArticle count={count} />
              </FormPair>
              {/* Enter in a quantity field checks the differences, as the button does. */}
              <form id={COUNT_FORM_ID} onSubmit={review.start} aria-label="Gezählte Mengen">
                {shown.length === 0 ? (
                  <CountLinesEmpty hasLines={lines.length > 0} onClearSearch={() => setSearch('')} />
                ) : (
                  <ul className="divide-y">
                    {shown.map((line) => (
                      <CountLineRow
                        key={line.itemId}
                        line={line}
                        drafts={drafts}
                        readOnly={review.isPending}
                        saving={busy.isBusy(line.itemId)}
                      />
                    ))}
                  </ul>
                )}
              </form>
            </RecordBody>
          ),
        }}
      />
      <DiscardCount countId={count.id} open={discarding} onOpenChange={setDiscarding} />
    </>
  );
}

/**
 * One article of the count: its counted quantity saves when the field loses
 * focus; an empty field is „nicht gezählt“.
 */
function CountLineRow({
  line,
  drafts,
  readOnly,
  saving,
}: {
  line: StockCountLine;
  drafts: ReturnType<typeof useStockCountDrafts>;
  readOnly: boolean;
  saving: boolean;
}) {
  const draft = drafts.draftOf(line.itemId);
  const error = drafts.errorOf(line.itemId);
  return (
    <QuantityRow
      id={countInputId(line.itemId)}
      name={line.name}
      detail={`${line.sku ? `${line.sku} · ` : ''}Bestand ${formatInventoryQuantity(line.onHand, line.unit, 3)}${
        line.counted === null && !saving ? ' · nicht gezählt' : ''
      }`}
      label={`${line.name}: gezählte Menge`}
      error={error}
      // The unit the field counts in: the draft's when one is open.
      unit={getInventoryUnitLabel(drafts.unitOf(line))}
      saving={saving}
      enterKeyHint="done"
      readOnly={readOnly}
      autoComplete="off"
      placeholder="–"
      value={draft ?? (line.counted === null ? '' : formatDecimalDe(line.counted, 3))}
      onChange={(event) => drafts.edit(line, event.target.value)}
      onBlur={() => void drafts.save(line.itemId)}
      onDiscard={!!error && draft !== undefined && (() => drafts.discard(line.itemId))}
    />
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
    <Field density="form" label="Artikel hinzufügen" htmlFor="stock-count-add" error={error}>
      <InlinePending active={add.isPending} label="Artikel wird hinzugefügt">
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
      </InlinePending>
    </Field>
  );
}

/** „Zählung verwerfen“, also offered when the count cannot be shown. */
export function DiscardCount({
  countId,
  trigger,
  open,
  onOpenChange,
}: {
  countId: string;
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const discard = useServerAction(discardInventoryStockCount);
  return (
    <ConfirmActionDialog
      trigger={trigger}
      open={open}
      onOpenChange={onOpenChange}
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
