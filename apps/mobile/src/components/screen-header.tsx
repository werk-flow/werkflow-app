import type { NativeStackHeaderProps, NativeStackNavigationOptions } from 'expo-router/native-stack';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/icon';

/** A screen's title on the left, after the way back on an inner screen, over a line. */
function ScreenHeader({ back, navigation, options }: NativeStackHeaderProps) {
  const { top } = useSafeAreaInsets();
  return (
    <View className="border-b border-border bg-background" style={{ paddingTop: top }}>
      <View style={styles.row}>
        {back && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zurück"
            // A second tap while the screen leaves would go back once more.
            onPress={() => navigation.isFocused() && navigation.goBack()}
            className="rounded-md active:bg-muted"
            style={styles.back}
          >
            <Icon symbol="arrow-left" size={20} role="foreground" />
          </Pressable>
        )}
        <Text
          accessibilityRole="header"
          className="flex-1 font-heading font-semibold text-foreground"
          style={[styles.title, !back && styles.start]}
        >
          {options.title}
        </Text>
      </View>
    </View>
  );
}

/** What every destination's stack shares. */
export const STACK_OPTIONS: NativeStackNavigationOptions = {
  header: (props) => <ScreenHeader {...props} />,
  // iOS swipes back from anywhere on the screen, not only the edge (decision 0013).
  fullScreenGestureEnabled: true,
};

const styles = StyleSheet.create({
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', paddingRight: 16 },
  back: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, lineHeight: 28, letterSpacing: -0.2, paddingVertical: 4 },
  start: { paddingLeft: 16 },
});
