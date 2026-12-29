import { formatDecimalDe, parseDecimalInput } from '@werkflow/domain/decimal';
import { useRef, useState, type Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import type { FieldHandle } from '@/components/ui/form-scroll';
import { IconButton } from '@/components/ui/icon-button';
import { TextField } from '@/components/ui/text-field';

/**
 * A quantity to type, with one less and one more beside it. A step puts a new field in place of the old
 * one, because nothing writes into a field somebody types in (text-field.tsx).
 */
export function QuantityStepper({
  ref,
  label,
  less,
  more,
  initial,
  onChange,
}: {
  ref?: Ref<FieldHandle>;
  label: string;
  /** What a screen reader says for the two buttons. */
  less: string;
  more: string;
  /** What stands in the field when it appears. */
  initial: string;
  onChange: (typed: string) => void;
}) {
  const typed = useRef(initial);
  const [shown, setShown] = useState({ text: initial, steps: 0 });
  const change = (text: string): void => {
    typed.current = text;
    onChange(text);
  };
  const step = (by: number): void => {
    // Thousandths, as every quantity is stored, and never below nothing.
    const next = Math.max(0, Math.round((parseDecimalInput(typed.current) + by) * 1000) / 1000);
    const text = formatDecimalDe(next, 3);
    change(text);
    setShown(({ steps }) => ({ text, steps: steps + 1 }));
  };
  return (
    <View style={styles.row}>
      <IconButton outlined symbol="minus" label={less} onPress={() => step(-1)} />
      <View style={styles.field}>
        <TextField
          ref={ref ?? null}
          key={shown.steps}
          label={label}
          kind="quantity"
          initial={shown.text}
          onChange={change}
        />
      </View>
      <IconButton outlined symbol="plus" label={more} onPress={() => step(1)} />
    </View>
  );
}

const styles = StyleSheet.create({
  // The buttons stand beside the field, not beside its label.
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  field: { flex: 1 },
});
