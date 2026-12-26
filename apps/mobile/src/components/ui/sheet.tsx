import { useEffect, type ReactNode } from 'react';
import { BackHandler, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from '@/components/ui/icon-button';
import { Heading, Text } from '@/components/ui/text';

/**
 * What a sheet over the open screen shows: its title and a line about it, the way back inside it if
 * there is one, and the way out. Its last control stays above the phone's own lower edge.
 */
export function Sheet({
  testID,
  title,
  description,
  onBack,
  onClose,
  children,
}: {
  testID: string;
  title: string;
  description: string | null;
  onBack?: (() => void) | undefined;
  onClose: () => void;
  children: ReactNode;
}) {
  const { bottom } = useSafeAreaInsets();
  // Android's back button takes the same way back, before the navigation closes the whole sheet.
  useEffect(() => {
    if (!onBack) return;
    const pressed = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => pressed.remove();
  }, [onBack]);
  const ios = Platform.OS === 'ios';
  return (
    <>
      {/* The native sheet subtracts a fixed first sibling from the scroll view's height on iOS. */}
      {ios && <View collapsable={false} style={styles.grabber} />}
      <ScrollView
        testID={testID}
        nestedScrollEnabled
        className="bg-background"
        style={!ios && { marginBottom: bottom }}
        contentContainerStyle={{ paddingBottom: ios ? bottom + 16 : 16 }}
      >
        <View style={styles.header}>
          {onBack && <IconButton symbol="arrow-left" label="Zurück" onPress={onBack} />}
          <View style={[styles.title, !onBack && styles.start]}>
            <Heading size="header">{title}</Heading>
            {description && <Text tone="quiet">{description}</Text>}
          </View>
          <IconButton symbol="x" label="Schließen" onPress={onClose} />
        </View>
        <View style={styles.content}>{children}</View>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  grabber: { height: 16 },
  header: { flexDirection: 'row', alignItems: 'flex-start', paddingTop: Platform.OS === 'ios' ? 0 : 16 },
  title: { flex: 1, gap: 4, paddingTop: 12 },
  start: { paddingLeft: 16 },
  content: { gap: 12, paddingHorizontal: 16, paddingTop: 12 },
});
