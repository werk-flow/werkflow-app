import { getInventoryUnitLabel } from '@werkflow/copy/inventory-units';
import { formatDecimalDe } from '@werkflow/domain/decimal';
import { proposedMaterialQuantity } from '@werkflow/domain/material-line';
import { useRef, useState, type Ref } from 'react';
import { StyleSheet, View, type ViewInstance } from 'react-native';
import { STORAGE_FAILED } from '@/clock-messages';
import { RetryBanner } from '@/components/retry-banner';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { useFieldFocus, type FieldHandle } from '@/components/ui/form-scroll';
import { ChoiceRow } from '@/components/ui/list-row';
import { useMarkedFields } from '@/components/ui/marked-fields';
import { QuantityStepper } from '@/components/ui/quantity-stepper';
import { SkeletonLine } from '@/components/ui/skeleton';
import { Heading, Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { announceToWorker } from '@/components/worker-feedback';
import { useStock } from '@/components/use-articles';
import type { StoredBooking } from '@/material/booking-store';
import type { BookingTarget } from '@/material/choices';
import { placesFor, quantityOf, type Place } from '@/material/lines';
import {
  ACTIONS,
  LESS,
  MORE,
  NO_PLACE,
  NOTE,
  noteProblem,
  PLACE,
  PLACE_REQUIRED,
  placeLabel,
  QUANTITY,
  QUANTITY_REQUIRED,
  refusal,
  stillOpen,
  SEARCH_FAILED,
  STOCK_UNKNOWN,
} from '@/material-messages';
import { beginBooking, bindQuestion, retryRecent, saveBooking, useMaterial } from '@/session/phone-session';

/** The Lager a form proposes: the refused booking's, or the first one the article is known to lie in, as on the web. */
const proposedPlace = (places: Place[], old: StoredBooking | null, stockKnown: boolean): Place | null =>
  places.find(({ id }) => id === old?.location?.id) ??
  (stockKnown || places.length === 1 ? (places[0] ?? null) : null);

/** The Lager to choose, or why there is none. */
function Places({
  ref,
  places,
  unit,
  chosen,
  asking,
  stockKnown,
  onChoose,
}: {
  ref: Ref<FieldHandle>;
  places: Place[];
  unit: string;
  chosen: Place | null;
  asking: boolean;
  stockKnown: boolean;
  onChoose: (id: string) => void;
}) {
  const { field, control } = useFieldFocus<ViewInstance>(ref, 'choice');
  return (
    <View ref={field} collapsable={false} style={styles.part}>
      <Text weight="medium">
        {PLACE}
        <Text tone="quiet"> *</Text>
      </Text>
      {places.length > 0 ? (
        <View style={styles.wholeWidth}>
          {places.map((place, index) => (
            <ChoiceRow
              key={place.id}
              ref={index === 0 ? control : null}
              label={placeLabel(place, unit)}
              selected={place.id === chosen?.id}
              busy={false}
              onPress={() => onChoose(place.id)}
            />
          ))}
        </View>
      ) : asking ? (
        <SkeletonLine share={0.6} />
      ) : (
        <Text tone="quiet">{stockKnown ? NO_PLACE.stock : NO_PLACE.unknown}</Text>
      )}
    </View>
  );
}

/** One booking: how much, from or to which Lager, and a note. `onSaved` runs once the phone holds it. */
export function MaterialForm({
  target,
  offline,
  onSaved,
}: {
  target: BookingTarget;
  offline: boolean;
  onSaved: () => void;
}) {
  const { action, article, line, replaces } = target;
  const { unit } = article;
  // The booking's ids belong to this form, so a second tap makes no second one.
  const [draft] = useState(() => beginBooking({ ...target, replaces: replaces?.operationId ?? null }));
  const [initial] = useState(() =>
    formatDecimalDe(replaces?.quantity ?? proposedMaterialQuantity(action, line?.quantities), 3),
  );
  const typed = useRef(initial);
  const oldNote = replaces?.note ?? '';
  const note = useRef(oldNote);
  /** What the note's field shows when it locks and unlocks. */
  const [shownNote, setShownNote] = useState(oldNote);
  const { marked, requestFocus, cancelFocus } = useMarkedFields();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [failure, setFailure] = useState<'invalid_note' | 'not_saved' | null>(null);
  const [saving, setSaving] = useState(false);
  const { recent, recentFailed } = useMaterial();
  const known = target.known ?? recent?.articles.find(({ id }) => id === article.itemId) ?? null;
  const stock = useStock(article, known, offline || action === 'use');
  // The recent articles name the Lager of an unknown article, and further ones for a return. Reading them from
  // the phone can succeed without signal.
  const unread =
    recentFailed && !stock.asking && (action === 'return' || (action === 'take' && !stock.article));

  const places = action === 'use' ? [] : placesFor(action, stock.article, recent?.articles ?? [], line);
  const place =
    chosenId === null
      ? proposedPlace(places, replaces, stock.article !== null)
      : (places.find(({ id }) => id === chosenId) ?? null);

  const save = async (): Promise<void> => {
    cancelFocus();
    const quantity = quantityOf(typed.current);
    const missing =
      quantity === null ? QUANTITY_REQUIRED : action !== 'use' && !place ? PLACE_REQUIRED : null;
    setProblem(missing);
    setFailure(null);
    if (missing !== null || quantity === null) {
      if (missing) announceToWorker(missing);
      requestFocus();
      return;
    }
    if (!draft) return;
    const current = bindQuestion();
    setShownNote(note.current);
    setSaving(true);
    const result = await saveBooking(draft, { quantity, place, note: note.current });
    if (!current()) return;
    if (result === 'on_device') return onSaved();
    if (result === 'invalid_note') requestFocus();
    setFailure(result);
    setShownNote(note.current);
    setSaving(false);
  };

  const words = ACTIONS[action];
  return (
    <View style={styles.form}>
      <View style={styles.head}>
        <Heading size="page">{words.title}</Heading>
        <Text tone="quiet">{words.description}</Text>
      </View>
      {replaces ? <Banner tone="error" message={refusal(replaces)} /> : null}
      <View style={styles.head}>
        <Text weight="semibold">{article.name}</Text>
        {action !== 'take' && line && line.open > 0 ? (
          <Text size="hint" tone="quiet">
            {stillOpen(line.open, unit)}
          </Text>
        ) : null}
      </View>
      <QuantityStepper
        ref={problem === QUANTITY_REQUIRED ? marked : null}
        label={`${QUANTITY} (${getInventoryUnitLabel(unit)})`}
        less={LESS}
        more={MORE}
        initial={initial}
        onChange={(text) => void (typed.current = text)}
      />
      {action === 'use' ? null : (
        <Places
          ref={problem === PLACE_REQUIRED && places.length > 0 ? marked : null}
          places={places}
          unit={unit}
          chosen={place}
          asking={stock.asking}
          stockKnown={stock.article !== null}
          onChoose={setChosenId}
        />
      )}
      {(stock.failed || unread) && (
        <RetryBanner
          tone="error"
          message={SEARCH_FAILED}
          retry={async () => {
            if (stock.failed) stock.retry();
            if (recentFailed) await retryRecent();
          }}
        />
      )}
      {action === 'take' && offline && places.length > 0 ? (
        <Text size="hint" tone="quiet">
          {STOCK_UNKNOWN}
        </Text>
      ) : null}
      <TextField
        ref={failure === 'invalid_note' ? marked : null}
        label={NOTE}
        kind="lines"
        editable={!saving}
        optional
        initial={shownNote}
        error={failure === 'invalid_note' ? noteProblem(shownNote) : undefined}
        onChange={(text) => {
          note.current = text;
          if (failure === 'invalid_note') setFailure(null);
        }}
      />
      {problem ? <Text tone="danger">{problem}</Text> : null}
      {failure === 'not_saved' ? <Banner tone="error" message={STORAGE_FAILED} /> : null}
      <Button label={words.submit} busy={saving} onPress={() => void save()} />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 16 },
  head: { gap: 4 },
  part: { gap: 8 },
  wholeWidth: { marginHorizontal: -16 },
});
