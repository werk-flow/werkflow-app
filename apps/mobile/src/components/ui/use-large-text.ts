import { useWindowDimensions } from 'react-native';

/** Whether the reader set a text size at which what stands side by side stacks, and a bar's symbol stands beside its word. */
export const useLargeText = (): boolean => useWindowDimensions().fontScale >= 1.5;
