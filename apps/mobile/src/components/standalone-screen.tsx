import type { ReactNode } from 'react';
import { Image, ScrollView, StyleSheet, useColorScheme, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import logoDark from '../../assets/logo-dark.png';
import logoLight from '../../assets/logo-light.png';

/** A screen outside the app's navigation: WerkFlow's logo over its content, in one narrow column. */
export function StandaloneScreen({ testID, children }: { testID: string; children: ReactNode }) {
  const { top, bottom } = useSafeAreaInsets();
  const dark = useColorScheme() === 'dark';
  return (
    // No header and no bar hold the phone's edges here, so the page itself ends before them.
    <View className="bg-background" style={[styles.edges, { paddingTop: top, paddingBottom: bottom }]}>
      <ScrollView
        testID={testID}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.page}
      >
        <Image source={dark ? logoDark : logoLight} alt="WerkFlow" style={styles.logo} />
        <View style={styles.column}>{children}</View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  edges: { flex: 1 },
  page: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingTop: 48,
    paddingBottom: 24,
  },
  logo: { width: 182, height: 40, marginBottom: 32 },
  // The web's `max-w-md`, for a phone held wide or a tablet.
  column: { width: '100%', maxWidth: 448 },
});
