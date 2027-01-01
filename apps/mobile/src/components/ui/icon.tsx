import { Text } from 'react-native';
import { useRoleColor } from '@/role-color';

/** Lucide's code points, from the `lucide.css` of the font's release. */
const SYMBOLS = {
  activity: '\ue038',
  'arrow-left': '\ue048',
  'arrow-left-right': '\ue24a',
  'briefcase-business': '\ue5d5',
  camera: '\ue064',
  check: '\ue06c',
  'chevron-left': '\ue06e',
  'chevron-down': '\ue06d',
  'chevrons-up': '\ue074',
  'chevron-right': '\ue06f',
  'circle-alert': '\ue077',
  'circle-x': '\ue084',
  'circle-dashed': '\ue4b0',
  'circle-parking': '\ue3c9',
  'circle-check': '\ue226',
  'cloud-check': '\ue66e',
  coffee: '\ue096',
  eye: '\ue0ba',
  'eye-off': '\ue0bb',
  hammer: '\ue0ec',
  hourglass: '\ue296',
  house: '\ue0f5',
  'image-off': '\ue1c0',
  images: '\ue5c4',
  info: '\ue0f9',
  'key-round': '\ue4a3',
  'log-out': '\ue10e',
  'map-pin': '\ue111',
  menu: '\ue115',
  mic: '\ue118',
  minus: '\ue11c',
  navigation: '\ue123',
  'package-plus': '\ue268',
  phone: '\ue133',
  play: '\ue13c',
  plus: '\ue13d',
  'rotate-ccw': '\ue148',
  route: '\ue53e',
  square: '\ue167',
  timer: '\ue1e0',
  'triangle-alert': '\ue193',
  'user-round': '\ue468',
  'cloud-upload': '\ue091',
  'wifi-off': '\ue1af',
  x: '\ue1b2',
};
export type SymbolName = keyof typeof SYMBOLS;

/**
 * A Lucide symbol in a colour role, drawn from Lucide's own font. It is a picture: it keeps its size
 * at every text size, and a screen reader skips it. The word beside it or its button's label names it.
 */
export function Icon({ symbol, size, role }: { symbol: SymbolName; size: number; role: string }) {
  return (
    <Text
      aria-hidden
      allowFontScaling={false}
      style={{
        color: useRoleColor(role),
        fontFamily: 'lucide',
        fontSize: size,
        lineHeight: size,
        width: size,
        includeFontPadding: false,
      }}
    >
      {SYMBOLS[symbol]}
    </Text>
  );
}
