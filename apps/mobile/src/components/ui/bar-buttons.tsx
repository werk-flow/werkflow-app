import {
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type PressableProps,
} from 'react-native';
import { Icon, type SymbolName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';

/** The ring around the clock button, in the bar's colour. */
const CLOCK_RING = 5;
/** How far the clock with its ring stands above the bar, over the end of every screen. */
export const CLOCK_OVERLAP = 12 + CLOCK_RING;

/** iOS gives React Native's `tab` no trait, so VoiceOver would not say that an entry can be tapped. */
const ROLE = Platform.select({ ios: 'button', default: 'tab' } as const);

/** At a large text size a symbol stands beside its word, and a side of the bar stacks its entries. */
export const useLargeText = (): boolean => useWindowDimensions().fontScale >= 1.5;

type BarButtonProps = Pick<PressableProps, 'onPress' | 'onLongPress'> & { label: string; selected: boolean };

/** An entry of the bar: its symbol over its word. */
export function BarEntry({ label, symbol, selected, ...press }: BarButtonProps & { symbol: SymbolName }) {
  return (
    <Pressable
      {...press}
      accessibilityRole={ROLE}
      accessibilityState={{ selected }}
      className="rounded-md active:bg-sidebar-accent"
      style={useLargeText() ? styles.largeEntry : styles.entry}
    >
      <Icon symbol={symbol} size={22} role={selected ? 'sidebar-primary' : 'sidebar-muted-foreground'} />
      <Text size="bar" weight="semibold" tone={selected ? 'barCurrent' : 'bar'}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The raised round clock in the middle of the bar. Its symbol says what the clock does now. */
export function ClockButton({
  label,
  symbol,
  onPress,
}: {
  label: string;
  symbol: SymbolName;
  onPress: () => void;
}) {
  return (
    <View className="rounded-full bg-sidebar" style={styles.ring}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        className="rounded-full bg-sidebar-primary active:translate-y-0.5"
        style={styles.clock}
      >
        <Icon symbol={symbol} size={24} role="sidebar" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  entry: { width: '50%', alignItems: 'center', gap: 4, paddingTop: 8 },
  largeEntry: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  ring: { marginTop: -CLOCK_OVERLAP, padding: CLOCK_RING },
  clock: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
});
