import { useTabTrigger } from 'expo-router/ui';
import { useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type SymbolName } from '@/components/icon';
import type { Destination } from '@/destinations';

/** The ring around the clock button, in the bar's colour. */
const CLOCK_RING = 5;
/** How far the clock with its ring stands above the bar, over the end of every screen. */
export const CLOCK_OVERLAP = 12 + CLOCK_RING;

/** iOS gives React Native's `tab` and `tablist` no trait, so VoiceOver would not say that an entry can be tapped. */
const ROLES = Platform.select({
  ios: { bar: 'tabbar', entry: 'button' },
  default: { bar: 'tablist', entry: 'tab' },
} as const);

/** At a large text size a symbol stands beside its word, and a side stacks its entries. */
const useLargeText = (): boolean => useWindowDimensions().fontScale >= 1.5;

function Entry({ name, label, symbol }: { name: Destination; label: string; symbol: SymbolName }) {
  const { isFocused, onPress, onLongPress } = useTabTrigger({ name }).triggerProps;
  return (
    <Pressable
      accessibilityRole={ROLES.entry}
      accessibilityState={{ selected: isFocused }}
      onPress={onPress}
      onLongPress={onLongPress}
      className="rounded-md active:bg-sidebar-accent"
      style={useLargeText() ? styles.largeEntry : styles.entry}
    >
      <Icon symbol={symbol} size={22} role={isFocused ? 'sidebar-primary' : 'sidebar-muted-foreground'} />
      <Text
        className={`font-sans font-semibold ${isFocused ? 'text-sidebar-accent-foreground' : 'text-sidebar-foreground'}`}
        style={styles.label}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** Opens „Zeit“, until the clock itself opens over the current screen (werk-flow/werkflow-planning#702). */
function ClockButton() {
  const { isFocused, onPress, onLongPress } = useTabTrigger({ name: 'zeit' }).triggerProps;
  return (
    <View className="rounded-full bg-sidebar" style={styles.ring}>
      <Pressable
        accessibilityRole={ROLES.entry}
        accessibilityLabel="Zeiterfassung öffnen"
        accessibilityState={{ selected: isFocused }}
        onPress={onPress}
        onLongPress={onLongPress}
        className="rounded-full bg-sidebar-primary active:translate-y-0.5"
        style={styles.clock}
      >
        <Icon symbol="timer" size={24} role="sidebar" />
      </Pressable>
    </View>
  );
}

/** Whether Android's keyboard is open: it lifts the whole app, and the bar would stand on it. */
function useLiftedByKeyboard(): boolean {
  const [lifted, setLifted] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const shown = Keyboard.addListener('keyboardDidShow', () => setLifted(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setLifted(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return lifted;
}

/**
 * The phone's navigation: the dark bar with the raised clock in its middle. A side has room for two
 * entries. Kalender and Aufgaben take the places beside the clock once they have a screen.
 */
export function PhoneBar() {
  const { bottom } = useSafeAreaInsets();
  const large = useLargeText();
  if (useLiftedByKeyboard()) return null;
  return (
    // The colour runs on behind the system's buttons or gesture line.
    <View
      accessibilityRole={ROLES.bar}
      className="bg-sidebar"
      style={[styles.bar, { paddingBottom: bottom }]}
    >
      <View style={large ? styles.largeSide : styles.side}>
        <Entry name="heute" label="Heute" symbol="house" />
      </View>
      <View style={large ? styles.largeMiddle : styles.middle}>
        <ClockButton />
      </View>
      <View style={large ? styles.largeSide : [styles.side, styles.end]}>
        <Entry name="mehr" label="Mehr" symbol="menu" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row' },
  // Five equal columns: two on each side of the clock.
  side: { flex: 2, minHeight: 72, flexDirection: 'row' },
  middle: { flex: 1, alignItems: 'center' },
  end: { justifyContent: 'flex-end' },
  entry: { width: '50%', alignItems: 'center', gap: 4, paddingTop: 8 },
  label: { fontSize: 11, lineHeight: 16.5 },
  largeSide: { flex: 1, minHeight: 72, justifyContent: 'center', paddingVertical: 6 },
  largeMiddle: { width: 68, alignItems: 'center' },
  largeEntry: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  ring: { marginTop: -CLOCK_OVERLAP, padding: CLOCK_RING },
  clock: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
});
