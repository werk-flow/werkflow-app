import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { DELETE, MARKER_LABELS, STORAGE_FAILED } from '@/clock-messages';
import { RetryBanner } from '@/components/retry-banner';
import { SkeletonLine } from '@/components/ui/skeleton';
import { confirmDeletion } from '@/components/questions';
import { Banner } from '@/components/ui/banner';
import { Button, ButtonRow } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import type { SymbolName } from '@/components/ui/icon';
import { StatusPill, type PillState } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { ListCut, VisitSection } from '@/components/visit-section';
import type { StoredBooking } from '@/material/booking-store';
import { canBookAnew, deletedWith, materialLines, type Action, type MaterialLine } from '@/material/lines';
import {
  BOOK_ANEW,
  BOOKING_STOPPED,
  bookingLine,
  deletionQuestion,
  KEPT_HERE,
  lineCount,
  refusal,
  STEPS,
  TAKE_FURTHER,
  UNPLANNED,
  WAITS_FOR_TAKE,
} from '@/material-messages';
import { ARRIVED, NOT_ARRIVED } from '@/sending-messages';
import { bindQuestion, deleteBooking, refreshMaterial, useMaterial } from '@/session/phone-session';
import { EMPTY, MATERIAL, materialFacts } from '@/visit-messages';

const SYMBOLS: Record<Action, SymbolName> = { take: 'circle-check', use: 'hammer', return: 'rotate-ccw' };

/** Where a booking stands, in a word. `line` are the others on its line. */
function standing(
  { state, lostAt }: StoredBooking,
  line: readonly StoredBooking[],
  offline: boolean,
): { state: PillState; label: string } {
  if (state === 'refused')
    return { state: 'problem', label: lostAt === null ? NOT_ARRIVED : BOOKING_STOPPED };
  if (state === 'recorded') return { state: 'done', label: ARRIVED };
  if (
    state === 'held' &&
    line.some((other) => other.action === 'take' && other.state === 'refused' && other.lostAt === null)
  )
    return { state: 'waiting', label: WAITS_FOR_TAKE };
  return offline
    ? { state: 'waiting', label: MARKER_LABELS.waiting }
    : { state: 'sending', label: MARKER_LABELS.sending };
}

type Open = (params: { action: Action; lineId?: string; replaces?: string }) => void;

/** A booking the job's pack does not count yet, apart from the server's quantities. */
function BookingRow({
  booking,
  line,
  offline,
  open,
}: {
  booking: StoredBooking;
  line: MaterialLine;
  offline: boolean;
  /** Null where nothing can be booked. */
  open: Open | null;
}) {
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);
  const { operationId, action, lineId, state } = booking;
  const remove = async (): Promise<void> => {
    const current = bindQuestion();
    if (
      !(await confirmDeletion(deletionQuestion(booking, deletedWith(booking, line.bookings)))) ||
      !current()
    )
      return;
    setDeleting(true);
    setFailed(!(await deleteBooking(operationId)));
    setDeleting(false);
  };
  return (
    <View className="rounded-md bg-muted" style={styles.booking}>
      <View style={styles.pills}>
        <StatusPill {...standing(booking, line.bookings, offline)} />
        <Text>{bookingLine(booking)}</Text>
      </View>
      {booking.note ? (
        <Text size="hint" tone="quiet">
          {booking.note}
        </Text>
      ) : null}
      {state === 'refused' ? (
        <>
          <Text>{refusal(booking)}</Text>
          {failed ? <Banner tone="error" message={STORAGE_FAILED} /> : null}
          <View style={styles.steps}>
            {open && canBookAnew(booking, line.gone) ? (
              <Button
                variant="outline"
                label={BOOK_ANEW}
                spoken={`${BOOK_ANEW}: ${booking.name}`}
                busy={deleting}
                onPress={() => open({ action, lineId, replaces: operationId })}
              />
            ) : null}
            <Button
              variant="danger"
              label={DELETE}
              spoken={`${DELETE}: ${booking.name}`}
              busy={deleting}
              onPress={() => void remove()}
            />
          </View>
        </>
      ) : null}
    </View>
  );
}

function LineRow({ line, offline, open }: { line: MaterialLine; offline: boolean; open: Open | null }) {
  // As on the web: what is not taken can be neither used nor returned.
  const actions: Action[] = line.open > 0 ? ['take', 'use', 'return'] : ['take'];
  return (
    <View style={styles.line}>
      <Text weight="medium">{line.name}</Text>
      {line.stands && line.quantities.plannedQuantity === 0 ? (
        <View style={styles.pills}>
          <StatusPill state="quiet" label={UNPLANNED} />
        </View>
      ) : null}
      {(line.counted ? materialFacts(line.counted) : []).map((fact) => (
        <Text key={fact} size="hint" tone="quiet">
          {fact}
        </Text>
      ))}
      {line.bookings.map((booking) => (
        <BookingRow key={booking.operationId} booking={booking} line={line} offline={offline} open={open} />
      ))}
      {open && line.stands ? (
        <ButtonRow
          buttons={actions.map((action) => ({
            variant: 'outline',
            symbol: SYMBOLS[action],
            label: STEPS[action],
            spoken: `${STEPS[action]}: ${line.name}`,
            onPress: () => open({ action, lineId: line.id }),
          }))}
        />
      ) : null}
    </View>
  );
}

/**
 * The material of an Einsatz: the server's quantities, what waits here beside them, and the steps of each
 * line. Without a `pack` it shows only what this phone holds for the job, and nothing where it holds none.
 */
export function MaterialSection({
  jobId,
  pack,
  offline,
  bookable,
}: {
  jobId: string;
  pack: FieldWorkPack | null;
  offline: boolean;
  /** Whether the job still takes bookings, as the web's work pack does. */
  bookable: boolean;
}) {
  const router = useRouter();
  const { bookings, read } = useMaterial();
  if (read === 'unavailable') return null;
  const ready = read === 'ready';
  const lines = materialLines(pack, ready ? bookings : [], jobId);
  if (ready && !pack && lines.length === 0) return null;
  const open: Open = (params) => router.push({ pathname: '/einsatz/material', params: { jobId, ...params } });
  const waits = lines.some((line) =>
    line.bookings.some(({ state }) => state === 'waiting' || state === 'held'),
  );
  const cut = pack?.materialLines.overflow ?? false;
  return (
    <VisitSection title={MATERIAL} count={lines.length > 0 && !cut ? lineCount(lines.length) : undefined}>
      {read === 'failed' ? (
        <RetryBanner tone="error" message={STORAGE_FAILED} retry={refreshMaterial} />
      ) : !ready ? (
        <SkeletonLine share={0.6} />
      ) : null}
      {offline && waits ? (
        <Text size="hint" tone="quiet">
          {KEPT_HERE}
        </Text>
      ) : null}
      {ready && lines.length === 0 ? <EmptyState {...EMPTY.material} /> : null}
      <View>
        {lines.map((line, index) => (
          <View key={`${line.id} ${line.itemId}`} className={index > 0 ? 'border-t border-border' : ''}>
            <LineRow line={line} offline={offline} open={bookable && ready ? open : null} />
          </View>
        ))}
      </View>
      <ListCut overflow={cut} />
      {bookable && ready ? (
        <Button
          variant="outline"
          symbol="package-plus"
          label={TAKE_FURTHER}
          onPress={() => open({ action: 'take' })}
        />
      ) : null}
    </VisitSection>
  );
}

const styles = StyleSheet.create({
  line: { gap: 8, paddingVertical: 12 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  booking: { gap: 8, padding: 12 },
  steps: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
