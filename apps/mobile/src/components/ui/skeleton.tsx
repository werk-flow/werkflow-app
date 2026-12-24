import { StyleSheet, useWindowDimensions, View } from 'react-native';

/** A quiet bar where a line of `Text` will stand, as long as it is likely to be. It stands still. */
export function SkeletonLine({ share, size = 'body' }: { share: number; size?: 'body' | 'hint' }) {
  // The line's height, which grows with the reader's text size, so nothing jumps when the words arrive.
  const { fontScale } = useWindowDimensions();
  return (
    <View style={[styles.line, { height: (size === 'body' ? 20 : 16) * fontScale }]}>
      <View className="rounded-sm bg-muted" style={{ height: '60%', width: `${share * 100}%` }} />
    </View>
  );
}

const styles = StyleSheet.create({ line: { justifyContent: 'center' } });
