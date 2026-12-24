import { View } from 'react-native';

/** A line of text that is still on its way. */
export function SkeletonLine({ width, height = 16 }: { width: `${number}%`; height?: number }) {
  return <View className="rounded-sm bg-muted" style={{ width, height }} />;
}
