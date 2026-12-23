import type { ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { CLOCK_OVERLAP } from '@/components/ui/bar-buttons';

/**
 * A screen's scrolling content. It ends below the raised clock's reach, so the clock never covers the
 * last control, and iOS moves a focused field above the keyboard.
 */
export function Screen({ testID, children }: { testID: string; children: ReactNode }) {
  return (
    <ScrollView
      testID={testID}
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ content: { paddingBottom: CLOCK_OVERLAP + 16 } });
