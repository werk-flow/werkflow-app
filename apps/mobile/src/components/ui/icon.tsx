import { Text } from 'react-native';
import { useRoleColor } from '@/role-color';

/** Lucide's code points, from the `lucide.css` of the font's release. */
const SYMBOLS = {
  'arrow-left': '\ue048',
  'arrow-left-right': '\ue24a',
  'briefcase-business': '\ue5d5',
  check: '\ue06c',
  'chevron-right': '\ue06f',
  'circle-alert': '\ue077',
  'circle-x': '\ue084',
  coffee: '\ue096',
  eye: '\ue0ba',
  'eye-off': '\ue0bb',
  hourglass: '\ue296',
  house: '\ue0f5',
  info: '\ue0f9',
  'log-out': '\ue10e',
  menu: '\ue115',
  play: '\ue13c',
  route: '\ue53e',
  square: '\ue167',
  timer: '\ue1e0',
  'triangle-alert': '\ue193',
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
