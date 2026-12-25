/** Metro turns an imported picture into the source of an `Image`, with its sizes for each screen. */
declare module '*.png' {
  import type { ImageSourcePropType } from 'react-native';
  const source: ImageSourcePropType;
  export default source;
}
