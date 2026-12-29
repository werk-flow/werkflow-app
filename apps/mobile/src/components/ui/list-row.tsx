import type { Ref } from 'react';
import { Pressable, StyleSheet, View, type ViewInstance } from 'react-native';
import { Icon, type SymbolName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';

/** A row that leads to another screen. It spans the screen, so the whole width takes the tap. */
export function ListRow({
  label,
  busy = false,
  onPress,
}: {
  label: string;
  /** What it opens is on its way: highlighted, and no second tap counts. */
  busy?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      className={`active:bg-muted ${busy ? 'bg-muted' : ''}`}
    >
      <View className="border-b border-border" style={styles.row}>
        <View style={styles.label}>
          <Text weight="semibold" tone="link">
            {label}
          </Text>
        </View>
        <Icon symbol="chevron-right" size={20} role="primary-text" />
      </View>
    </Pressable>
  );
}

/** One of several to choose from. The chosen one has a check mark, which a screen reader hears as selected. */
export function ChoiceRow({
  ref,
  label,
  selected,
  busy,
  onPress,
}: {
  ref?: Ref<ViewInstance>;
  label: string;
  selected: boolean;
  /** A choice runs: dimmed, and no second tap counts. */
  busy: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      className={`active:bg-muted ${busy ? 'opacity-50' : ''}`}
    >
      <View className="border-b border-border" style={styles.row}>
        <View style={styles.label}>
          <Text weight={selected ? 'semibold' : 'regular'}>{label}</Text>
        </View>
        {selected && <Icon symbol="check" size={20} role="primary-text" />}
      </View>
    </Pressable>
  );
}

/** Something to take into a form, with what tells it apart under its name. One that cannot be taken says so by itself. */
export function PickRow({
  label,
  details,
  available,
  onPress,
}: {
  label: string;
  details: readonly string[];
  available: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[label, ...details].join(', ')}
      accessibilityState={{ disabled: !available }}
      disabled={!available}
      onPress={onPress}
      className={`active:bg-muted ${available ? '' : 'bg-muted'}`}
    >
      <View className="border-b border-border" style={styles.row}>
        <View style={styles.label}>
          <Text weight="medium">{label}</Text>
          {details.map((detail) => (
            <Text key={detail} size="hint" tone="quiet">
              {detail}
            </Text>
          ))}
        </View>
        <Icon symbol="plus" size={20} role="muted-foreground" />
      </View>
    </Pressable>
  );
}

/** A row that ends something, such as the session: its symbol and its words in red, and no way onward. */
export function DangerRow({
  label,
  symbol,
  busy,
  onPress,
}: {
  label: string;
  symbol: SymbolName;
  /** What it ends still takes a moment: dimmed, and no second tap counts. */
  busy: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      className={`active:bg-muted ${busy ? 'opacity-50' : ''}`}
    >
      <View className="border-b border-border" style={styles.row}>
        <Icon symbol={symbol} size={20} role="destructive" />
        <View style={styles.label}>
          <Text weight="semibold" tone="danger">
            {label}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    paddingVertical: 10,
  },
  label: { flex: 1 },
});
