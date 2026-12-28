import { createContext, useContext, useState, type ReactNode } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
  type ViewInstance,
} from 'react-native';
import { PageNotices } from '@/components/notices';
import { CLOCK_OVERLAP } from '@/components/ui/bar-buttons';
import { useParts } from '@/components/ui/show-part';
import { useRoleColor } from '@/role-color';

const ShowPart = createContext<(part: ViewInstance | null) => void>(() => undefined);
/** Brings a part of the screen around it to the top and keeps it there, for an answer that would else come out of sight. */
export const useShowPart = () => useContext(ShowPart);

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
 * last control, and iOS moves a focused field above the keyboard. A `footer` stays below the content.
 */
export function Screen({
  testID,
  refresh,
  footer,
  children,
}: {
  testID: string;
  /** What a pull from the top does; without it there is no pull. */
  refresh?: () => Promise<void>;
  /** The screen's next step, always in reach; without it the content has the whole screen. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const { view, content, show, contentChanged, touched } = useParts<ScrollViewInstance, ViewInstance>();
  return (
    <View style={styles.screen}>
      <ScrollView
        ref={view}
        testID={testID}
        refreshControl={usePull(refresh)}
        onContentSizeChange={contentChanged}
        onTouchStart={touched}
        automaticallyAdjustKeyboardInsets
        // A number pad has no key that closes it, nor has the keyboard of a field with several lines.
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={footer ? styles.contentOverFooter : styles.content}
      >
        <View ref={content}>
          <PageNotices />
          <ShowPart value={show}>{children}</ShowPart>
        </View>
      </ScrollView>
      {footer && (
        <View className="border-t border-border bg-background" style={styles.footer}>
          {footer}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingBottom: CLOCK_OVERLAP + 16 },
  contentOverFooter: { paddingBottom: 16 },
  footer: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: CLOCK_OVERLAP + 8 },
});
