import { requireNativeView } from 'expo';
import type { Ref } from 'react';
import { StyleSheet, useWindowDimensions, View, type ViewProps } from 'react-native';
import { DRAW, EMPTY_PAD, SIGNED } from '@/decision-messages';

export type PadHandle = { finish: () => Promise<Uint8Array | null> };
const Drawing = requireNativeView<ViewProps & { ref: Ref<PadHandle>; onInk: () => void }>(
  'WerkFlowSignaturePad',
);

/** Outside the scrolling controls, in a full-screen modal without a back gesture. */
export function SignaturePad({ ref, ink, onInk }: { ref: Ref<PadHandle>; ink: boolean; onInk: () => void }) {
  // Reserve room for scrollable controls even when the window is wider than it is tall.
  const { height } = useWindowDimensions();
  return (
    <View style={styles.place}>
      <View
        className="overflow-hidden rounded-md border border-border"
        style={[styles.frame, { maxWidth: height * 0.75 }]}
      >
        <Drawing
          ref={ref}
          accessible
          accessibilityLabel={DRAW}
          accessibilityValue={{ text: ink ? SIGNED : EMPTY_PAD }}
          onInk={onInk}
          style={styles.drawing}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  place: { marginTop: 16, marginHorizontal: 16, alignItems: 'center' },
  frame: { width: '100%' },
  drawing: { aspectRatio: 2, width: '100%' },
});
