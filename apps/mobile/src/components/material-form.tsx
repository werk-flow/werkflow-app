import { getInventoryUnitLabel } from '@werkflow/copy/inventory-units';
import { formatDecimalDe } from '@werkflow/domain/decimal';
import { proposedMaterialQuantity } from '@werkflow/domain/material-line';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { STORAGE_FAILED } from '@/clock-messages';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ChoiceRow } from '@/components/ui/list-row';
import { QuantityStepper } from '@/components/ui/quantity-stepper';
import { SkeletonLine } from '@/components/ui/skeleton';
import { Heading, Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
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
  PLACE,
  PLACE_REQUIRED,
  placeLabel,
  QUANTITY,
  QUANTITY_REQUIRED,
  refusal,
  stillOpen,
  STOCK_UNKNOWN,
} from '@/material-messages';
import { beginBooking, saveBooking, useMaterial } from '@/session/phone-session';

/** The Lager a form proposes: the refused booking's, or the first one the article is known to lie in, as on the web. */
const proposedPlace = (places: Place[], old: StoredBooking | null, stockKnown: boolean): Place | null =>
  places.find(({ id }) => id === old?.location?.id) ??
  (stockKnown || places.length === 1 ? (places[0] ?? null) : null);

/** The Lager to choose, or why there is none. */
function Places({
  places,
  unit,
  chosen,
  asking,
  stockKnown,
  onChoose,
}: {
  places: Place[];
  unit: string;
  chosen: Place | null;
  asking: boolean;
  stockKnown: boolean;
  onChoose: (id: string) => void;
}) {
  return (
    <View style={styles.part}>
      <Text weight="medium">
        {PLACE}
        <Text tone="quiet"> *</Text>
      </Text>
      {places.length > 0 ? (
        <View style={styles.wholeWidth}>
          {places.map((place) => (
            <ChoiceRow
              key={place.id}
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
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [notSaved, setNotSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const { recent } = useMaterial();
  const known = target.known ?? recent?.articles.find(({ id }) => id === article.itemId) ?? null;
  const stock = useStock(article, known, offline || action === 'use');

  const places = action === 'use' ? [] : placesFor(action, stock.article, recent?.articles ?? []);
  const place =
    chosenId === null
      ? proposedPlace(places, replaces, stock.article !== null)
      : (places.find(({ id }) => id === chosenId) ?? null);

  const save = async (): Promise<void> => {
    const quantity = quantityOf(typed.current);
    const missing =
      quantity === null ? QUANTITY_REQUIRED : action !== 'use' && !place ? PLACE_REQUIRED : null;
    setProblem(missing);
    setNotSaved(false);
    if (missing !== null || quantity === null || !draft) return;
    setSaving(true);
    const result = await saveBooking(draft, { quantity, place, note: note.current });
    if (result === 'on_device') return onSaved();
    setNotSaved(true);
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
        label={`${QUANTITY} (${getInventoryUnitLabel(unit)})`}
        less={LESS}
        more={MORE}
        initial={initial}
        onChange={(text) => void (typed.current = text)}
      />
      {action === 'use' ? null : (
        <Places
          places={places}
          unit={unit}
          chosen={place}
          asking={stock.asking}
          stockKnown={stock.article !== null}
          onChoose={setChosenId}
        />
      )}
      {action === 'take' && offline && places.length > 0 ? (
        <Text size="hint" tone="quiet">
          {STOCK_UNKNOWN}
        </Text>
      ) : null}
      <TextField
        label={NOTE}
        kind="lines"
        optional
        initial={oldNote}
        onChange={(text) => void (note.current = text)}
      />
      {problem ? <Text tone="danger">{problem}</Text> : null}
      {notSaved ? <Banner tone="error" message={STORAGE_FAILED} /> : null}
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
