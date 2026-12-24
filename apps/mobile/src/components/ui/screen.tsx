import { useState, type ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { CLOCK_OVERLAP } from '@/components/ui/bar-buttons';
import { useRoleColor } from '@/role-color';

/** The pull from the top that asks the server again. It turns until `refresh` ended. */
function usePull(refresh: (() => Promise<void>) | undefined) {
  const [pulled, setPulled] = useState(false);
  const [wheel, ground] = [useRoleColor('primary-text'), useRoleColor('background')];
  if (!refresh) return undefined;
  const run = async (): Promise<void> => {
    setPulled(true);
    await refresh();
    setPulled(false);
  };
  return (
    <RefreshControl
      refreshing={pulled}
      onRefresh={() => void run()}
      tintColor={wheel}
      colors={[wheel]}
      progressBackgroundColor={ground}
    />
  );
}

/**
 * A screen's scrolling content. It ends below the raised clock's reach, so the clock never covers the
 * last control, and iOS moves a focused field above the keyboard.
 */
export function Screen({
  testID,
  refresh,
  children,
}: {
  testID: string;
  /** What a pull from the top does; without it there is no pull. */
  refresh?: () => Promise<void>;
  children: ReactNode;
}) {
  return (
    <ScrollView
      testID={testID}
      refreshControl={usePull(refresh)}
      automaticallyAdjustKeyboardInsets
      // A number pad on an iPhone has no key that closes it.
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ content: { paddingBottom: CLOCK_OVERLAP + 16 } });
