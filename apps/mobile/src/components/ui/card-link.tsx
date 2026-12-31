import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from '@/components/ui/icon';

/** The part of a card that opens what the card is about. It has no words of its own, so a screen reader says `spoken`. */
export function CardLink({
  spoken,
  onPress,
  children,
}: {
  spoken: string;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      onPress={onPress}
      className="rounded-md active:bg-muted"
      style={styles.link}
    >
      <View style={styles.content}>{children}</View>
      <Icon symbol="chevron-right" size={20} role="muted-foreground" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The press shows a little beyond the words, inside the card's edge.
  link: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: -8, padding: 8 },
  content: { flex: 1, gap: 12 },
});
