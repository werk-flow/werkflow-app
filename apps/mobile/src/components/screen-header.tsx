import type { NativeStackHeaderProps, NativeStackNavigationOptions } from 'expo-router/native-stack';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SessionBanner } from '@/components/session-banner';
import { StoppedReportBanner } from '@/components/stopped-report-banner';
import { StoppedTimeBanner } from '@/components/stopped-time-banner';
import { IconButton } from '@/components/ui/icon-button';
import { Heading } from '@/components/ui/text';

/**
 * A screen's title on the left, after the way back on an inner screen, over a line. Under it stands
 * what every screen must say about the connection and about work that stopped.
 */
function ScreenHeader({ back, navigation, options }: NativeStackHeaderProps) {
  const { top } = useSafeAreaInsets();
  return (
    <>
      <View className="border-b border-border bg-background" style={{ paddingTop: top }}>
        <View style={styles.row}>
          {back && (
            <IconButton
              symbol="arrow-left"
              label="Zurück"
              // A second tap while the screen leaves would go back once more.
              onPress={() => navigation.isFocused() && navigation.goBack()}
            />
          )}
          <View style={[styles.title, !back && styles.start]}>
            <Heading size="header">{options.title}</Heading>
          </View>
        </View>
      </View>
      <SessionBanner />
      <StoppedTimeBanner />
      <StoppedReportBanner />
    </>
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
  title: { flex: 1, paddingVertical: 4 },
  start: { paddingLeft: 16 },
});
