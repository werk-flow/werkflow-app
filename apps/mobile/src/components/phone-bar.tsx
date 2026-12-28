import { useRouter } from 'expo-router';
import { useTabTrigger } from 'expo-router/ui';
import { useEffect, useState } from 'react';
import { Keyboard, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { clockButtonLabel } from '@/clock-messages';
import { BarEntry, ClockButton } from '@/components/ui/bar-buttons';
import { useLargeText } from '@/components/ui/use-large-text';
import type { SymbolName } from '@/components/ui/icon';
import type { Destination } from '@/destinations';
import { useClock } from '@/session/phone-session';

/** iOS gives React Native's `tablist` no trait. */
const BAR_ROLE = Platform.select({ ios: 'tabbar', default: 'tablist' } as const);

function useBarButton(name: Destination) {
  const { isFocused, onPress, onLongPress } = useTabTrigger({ name }).triggerProps;
  return { selected: isFocused, onPress, onLongPress };
}

function Entry({ name, label, symbol }: { name: Destination; label: string; symbol: SymbolName }) {
  return <BarEntry label={label} symbol={symbol} {...useBarButton(name)} />;
}

/** Opens the clock over the current screen. */
function Clock() {
  const router = useRouter();
  const { state } = useClock().shown;
  return (
    <ClockButton
      label={clockButtonLabel(state)}
      symbol={state?.isOnBreak ? 'coffee' : state && !state.isClockedIn ? 'play' : 'timer'}
      onPress={() => router.navigate('/uhr')}
    />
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
    <View accessibilityRole={BAR_ROLE} className="bg-sidebar" style={[styles.bar, { paddingBottom: bottom }]}>
      <View style={large ? styles.largeSide : styles.side}>
        <Entry name="heute" label="Heute" symbol="house" />
      </View>
      <View style={large ? styles.largeMiddle : styles.middle}>
        <Clock />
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
  largeSide: { flex: 1, minHeight: 72, justifyContent: 'center', paddingVertical: 6 },
  largeMiddle: { width: 68, alignItems: 'center' },
});
