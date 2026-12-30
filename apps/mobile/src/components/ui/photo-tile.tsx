import type { ReactNode } from 'react';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Icon, type SymbolName } from '@/components/ui/icon';
import { useLargeText } from '@/components/ui/use-large-text';
import { Text } from '@/components/ui/text';

/** Square tiles, three in a row on a phone. */
export const PhotoGrid = ({ children }: { children: ReactNode }) => (
  <View style={styles.grid}>{children}</View>
);

/** One picture. `uri` is null once the phone no longer holds it: then `mark` and its words stand in its place. */
export function PhotoTile({
  name,
  uri,
  mark,
  broken,
  remove,
}: {
  /** What a screen reader calls it, with its state. */
  name: string;
  uri: string | null;
  mark: { symbol: SymbolName; role: string; label: string } | null;
  /** The words for a file the phone cannot draw. */
  broken: string;
  remove?: { label: string; onPress: () => void };
}) {
  const [failed, setFailed] = useState(false);
  const large = useLargeText();
  const shown = uri && !failed ? uri : null;
  return (
    <View
      className="overflow-hidden rounded-md border border-border bg-muted"
      style={mark && large ? styles.markedTile : styles.tile}
    >
      {shown ? (
        <Image
          accessible
          source={{ uri: shown }}
          alt={name}
          // A photo has some twelve million points, and a tile a few thousand.
          resizeMethod="resize"
          resizeMode="cover"
          onError={() => setFailed(true)}
          style={styles.picture}
        />
      ) : (
        !mark && (
          <View accessible accessibilityLabel={name} style={styles.middle}>
            <Icon symbol="image-off" size={20} role="muted-foreground" />
            <Text size="hint" tone="quiet">
              {broken}
            </Text>
          </View>
        )
      )}
      {mark && (
        <View
          aria-hidden={shown !== null}
          accessible={shown === null}
          accessibilityLabel={name}
          className="bg-background"
          style={styles.mark}
        >
          <Icon symbol={mark.symbol} size={13} role={mark.role} />
          <View style={styles.words}>
            <Text size="hint">{mark.label}</Text>
          </View>
        </View>
      )}
      {remove && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={remove.label}
          onPress={remove.onPress}
          style={styles.remove}
        >
          {({ pressed }) => (
            <View
              className={`rounded-full border border-border ${pressed ? 'bg-muted' : 'bg-background'}`}
              style={styles.cross}
            >
              <Icon symbol="x" size={16} role="foreground" />
            </View>
          )}
        </Pressable>
      )}
    </View>
  );
}

const tile = { flexBasis: '31%', minWidth: 96, maxWidth: 140, justifyContent: 'flex-end' } as const;
const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { ...tile, aspectRatio: 1 },
  markedTile: { ...tile, minHeight: 96, paddingTop: 48 },
  picture: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, padding: 4 },
  mark: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 3 },
  words: { flex: 1 },
  remove: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 48,
    height: 48,
    alignItems: 'flex-end',
    padding: 4,
  },
  cross: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
});
