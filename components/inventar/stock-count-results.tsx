'use client';

import { useState } from 'react';
import { ArrowLeft, ClipboardCheck, RotateCw } from 'lucide-react';

import type { RecordAction, StepAction } from '@/components/shared/record-actions';
import type { RecordStep } from '@/components/shared/record-groups';
import { RecordBody, RecordRow } from '@/components/shared/record-rows';
import type { ConfirmationClick } from '@/components/shared/use-confirmation-click';
import { useBanner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { useServerAction } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import { formatProfileName } from '@/lib/members/profile-name';
import { reviewStockCount, type StockCount, type StockCountLine } from '@/lib/inventory/stock-count';
import { bookInventoryStockCount, reviewInventoryStockCount } from '@/lib/inventory/stock-count-actions';
import { formatInventoryQuantity } from '@/lib/inventory/types';
import { formatBerlinDateTime } from '@/lib/utils';
import { CountRecord } from './stock-count-record';

// The review and the result of a stock count: its differences as on hand →
// counted, the booking of the reviewed revision, and the booked count.

const COUNT_FAILURES: Record<string, string> = {
  count_not_found: 'Diese Zählung gibt es nicht mehr. Vielleicht hat sie jemand verworfen.',
  count_booked: 'Diese Zählung ist schon gebucht und lässt sich nicht mehr ändern.',
  location_not_found: 'Dieses Lager ist archiviert. Die Zählung lässt sich nicht buchen.',
  item_not_found: 'Ein Artikel ist archiviert oder führt keinen Bestand. Setze ihn auf „nicht gezählt“.',
  stock_reserved:
    'Für einen Artikel ist mehr reserviert, als die Zählung im Lager übrig lässt. Gib zuerst die Reservierung im Auftrag frei; die Zählung bleibt offen.',
  unit_changed:
    'Die Einheit dieses Artikels hat sich geändert. Lade die Seite neu und zähle ihn in der neuen Einheit.',
};
const COUNT_FAILED = 'Das hat nicht geklappt. Bitte versuche es erneut.';

export function describeCountFailure(code: string): string {
  return describeFailure(code, COUNT_FAILURES, COUNT_FAILED);
}

/** The signed difference in the article's unit, „+2 Meter“ or „−1,5 Stück“. */
function formatDifference(line: StockCountLine): string {
  const delta = (line.counted ?? 0) - (line.reviewedOnHand ?? line.onHand);
  const sign = delta > 0 ? '+' : delta < 0 ? '−' : '±';
  return `${sign}${formatInventoryQuantity(Math.abs(delta), line.unit, 3)}`;
}

function DifferenceList({
  differences,
  changedItemIds = [],
}: {
  differences: readonly StockCountLine[];
  changedItemIds?: readonly string[];
}) {
  return (
    <ul className="divide-y" aria-label="Differenzen">
      {differences.map((line) => (
        <li key={line.itemId}>
          <RecordRow
            kind="line"
            title={line.name}
            amount={`${formatInventoryQuantity(line.reviewedOnHand ?? line.onHand, line.unit, 3)} → ${formatInventoryQuantity(line.counted ?? 0, line.unit, 3)}`}
            change={formatDifference(line)}
            details={[
              changedItemIds.includes(line.itemId) && (
                <ErrorText>
                  Der Bestand hat sich seit der Prüfung geändert. Prüfe die neue Differenz.
                </ErrorText>
              ),
            ]}
          />
        </li>
      ))}
    </ul>
  );
}

/** „2 Differenzen · 1 stimmen · 3 nicht gezählt“. */
function reviewSummary(count: StockCount): string {
  const { differences, matching, uncounted } = reviewStockCount(count.lines);
  return `${differences.length} ${differences.length === 1 ? 'Differenz' : 'Differenzen'} · ${matching} stimmen · ${uncounted} nicht gezählt`;
}

/**
 * „Zählung buchen“: books the reviewed revision. A count changed since is
 * reviewed again at once, and the articles whose stock moved are named.
 */
function useCountBooking(
  count: StockCount,
  reviewedRevision: number | null,
  onReviewed: (revision: number) => void,
  onChanged: (itemIds: readonly string[]) => void,
) {
  const settle = useSettleOnChange(count);
  const { showBanner } = useBanner();
  const [error, setError] = useState<string | null>(null);
  // A refused booking whose new review failed: this revision must be reviewed again first.
  const [unreviewedRevision, setUnreviewedRevision] = useState<number | null>(null);
  const book = useServerAction(async () => {
    const since = settle.markChange();
    const result = await bookInventoryStockCount({
      countId: count.id,
      revision: reviewedRevision ?? 0,
    }).catch(() => null);
    if (result?.success && result.status === 'changed') {
      // The review again, with the stock as it is now.
      const again = await reviewInventoryStockCount({ countId: count.id }).catch(() => null);
      if (again?.success) {
        onReviewed(again.revision);
        await settle(since);
      } else setUnreviewedRevision(count.revision);
    } else if (result?.success) {
      await settle(since);
    }
    return result;
  });

  async function confirm() {
    setError(null);
    const result = await book.run();
    if (!result?.success) {
      setError(describeCountFailure(result?.error ?? ''));
      return;
    }
    if (result.status === 'changed') {
      onChanged(result.changedItemIds);
      setError(
        'Der Bestand oder die Zählung hat sich seit der Prüfung geändert. Prüfe die Differenzen erneut.',
      );
      return;
    }
    showBanner({
      variant: 'success',
      message: `Zählung gebucht: ${result.corrections} ${result.corrections === 1 ? 'Korrektur' : 'Korrekturen'} in ${count.locationName}.`,
    });
  }

  return { book, confirm, error, needsReview: unreviewedRevision === count.revision };
}

/** „Erneut prüfen“: takes the place of the booking once the count moved on. */
function useReviewAgain(count: StockCount, onReviewed: (revision: number) => void) {
  const settle = useSettleOnChange(count);
  const [error, setError] = useState<string | null>(null);
  const review = useServerAction(async () => {
    const since = settle.markChange();
    const result = await reviewInventoryStockCount({ countId: count.id }).catch(() => null);
    if (result?.success) {
      onReviewed(result.revision);
      await settle(since);
    }
    return result;
  });
  const run = () =>
    void review.run().then((result) => {
      setError(result?.success ? null : describeCountFailure(result?.error ?? ''));
    });
  return { run, error, isPending: review.isPending };
}

/** The booking, or the new review once the count moved on, and what the booking changes. */
function reviewStep(
  count: StockCount,
  state: { stale: boolean; listed: number; differences: number; error: string | null },
  action: StepAction,
  back: RecordAction,
): RecordStep {
  const { stale, listed, differences } = state;
  const errors = [
    stale ? 'Die Zählung wurde seit der Prüfung geändert. Prüfe die Differenzen erneut.' : null,
    state.error,
  ].filter((error) => error !== null);
  return {
    title: `Nächster Schritt: ${action.label}`,
    detail: (
      <>
        <p>{reviewSummary(count)}</p>
        {!stale && listed > 0 && (
          <p>
            {`„Zählung buchen“ setzt den Bestand in ${count.locationName} für ${differences} Artikel auf die gezählte Menge. Nicht gezählte Artikel bleiben, wie sie sind.`}
          </p>
        )}
      </>
    ),
    action,
    secondary: [back],
    docked: true,
    ...(errors.length > 0 && {
      feedback: (
        <>
          {errors.map((error) => (
            <ErrorText key={error}>{error}</ErrorText>
          ))}
        </>
      ),
    }),
  };
}

type CountReviewProps = {
  count: StockCount;
  reviewedRevision: number | null;
  onReviewed: (revision: number) => void;
  changedItemIds: readonly string[];
  onChanged: (itemIds: readonly string[]) => void;
  guard: ConfirmationClick;
  onBack: () => void;
};

export function CountReview({
  guard,
  count,
  reviewedRevision,
  onReviewed,
  changedItemIds,
  onChanged,
  onBack,
}: CountReviewProps) {
  const { differences } = reviewStockCount(count.lines);
  // An article whose stock changed stays listed with its mark, also when it now matches.
  const listed = count.lines.filter(
    (line) => differences.includes(line) || (line.counted !== null && changedItemIds.includes(line.itemId)),
  );
  const { book, confirm, error, needsReview } = useCountBooking(
    count,
    reviewedRevision,
    onReviewed,
    onChanged,
  );
  const again = useReviewAgain(count, onReviewed);
  // Another entry or review since this screen's review shows here first; the booking would refuse it.
  const stale = count.revision !== reviewedRevision || needsReview;
  const step = reviewStep(
    count,
    // Once the count moved on, the answer to the earlier booking no longer holds.
    { stale, listed: listed.length, differences: differences.length, error: stale ? again.error : error },
    stale
      ? {
          id: 'erneut-pruefen',
          confirmation: guard(false),
          label: 'Erneut prüfen',
          icon: RotateCw,
          onClick: again.run,
          pending: again.isPending,
        }
      : {
          id: 'zaehlung-buchen',
          confirmation: guard(true),
          label: 'Zählung buchen',
          icon: ClipboardCheck,
          onClick: () => void confirm(),
          pending: book.isPending,
        },
    {
      id: 'weiter-zaehlen',
      label: 'Weiter zählen',
      icon: ArrowLeft,
      onClick: onBack,
      disabled: book.isPending,
    },
  );

  return (
    <CountRecord
      count={count}
      next={step}
      section={
        stale
          ? undefined
          : {
              title: 'Differenzen',
              count: listed.length,
              content:
                listed.length === 0 ? (
                  <EmptyState
                    size="compact"
                    title="Keine Differenzen."
                    reason="Jede gezählte Menge stimmt mit dem Bestand."
                    nextStep="Die Buchung schließt die Zählung ohne Korrektur."
                  />
                ) : (
                  <DifferenceList differences={listed} changedItemIds={changedItemIds} />
                ),
            }
      }
    />
  );
}

export function BookedCount({ count }: { count: StockCount }) {
  const { differences } = reviewStockCount(count.lines);
  const bookedBy = count.bookedBy
    ? formatProfileName({
        first_name: count.bookedBy.firstName,
        last_name: count.bookedBy.lastName,
        email: count.bookedBy.email,
      })
    : 'Unbekannt';
  return (
    <CountRecord
      count={count}
      section={{
        title: 'Ergebnis',
        ...(count.bookedAt && {
          note: `Gebucht am ${formatBerlinDateTime(count.bookedAt)} von ${bookedBy}.`,
        }),
        content: (
          <RecordBody>
            <p className="text-action text-muted-foreground">{reviewSummary(count)}</p>
            {differences.length === 0 ? (
              <EmptyState
                size="compact"
                title="Keine Differenzen."
                reason="Der Bestand stimmte mit der Zählung."
                done
              />
            ) : (
              <DifferenceList differences={differences} />
            )}
          </RecordBody>
        ),
      }}
    />
  );
}
