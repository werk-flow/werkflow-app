import { StyleSheet, Text, View } from 'react-native';

/**
 * The running time in WerkFlow's figures on a dark card, its seconds small beside it. A screen
 * reader says `spoken`. Beyond 1.5 the hours and minutes no longer fit beside each other on a small phone.
 */
export function Figure({ time, seconds, spoken }: { time: string; seconds: string; spoken: string }) {
  return (
    <View accessible accessibilityLabel={spoken}>
      <Text
        maxFontSizeMultiplier={1.5}
        className="font-figure font-bold text-sidebar-accent-foreground"
        style={styles.time}
      >
        {time}
        <Text maxFontSizeMultiplier={1.5} className="text-sidebar-foreground" style={styles.seconds}>
          {seconds}
        </Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  time: { fontSize: 64, lineHeight: 68, fontVariant: ['tabular-nums'] },
  seconds: { fontSize: 26 },
});
