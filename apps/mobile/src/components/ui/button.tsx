import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, type SymbolName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useLargeText } from '@/components/ui/use-large-text';

const VARIANTS = {
  /** The one filled action of a screen. */
  primary: {
    box: 'bg-primary active:bg-primary-active',
    tone: 'onPrimary',
    symbolRole: 'primary-foreground',
    role: 'button',
  },
  outline: {
    box: 'border border-border bg-background active:bg-muted',
    tone: 'default',
    symbolRole: 'foreground',
    role: 'button',
  },
  /** On a dark card in the bar's colours. */
  rail: {
    box: 'bg-sidebar-accent active:bg-sidebar',
    tone: 'barCurrent',
    symbolRole: 'sidebar-accent-foreground',
    role: 'button',
  },
  /** Ends or deletes something, after a question. */
  danger: { box: 'active:bg-muted', tone: 'danger', symbolRole: 'destructive', role: 'button' },
  /** An action on one row of a list, beside many like it. */
  quiet: { box: 'active:bg-muted', tone: 'link', symbolRole: 'primary-text', role: 'button' },
  /** Opens a web page in the browser. */
  link: { box: 'active:bg-muted', tone: 'link', symbolRole: 'primary-text', role: 'link' },
} as const;

type ButtonProps = {
  label: string;
  /** What a screen reader says where `label` alone does not name the target. */
  spoken?: string;
  symbol?: SymbolName;
  variant?: keyof typeof VARIANTS;
  /** Where the lines of a label that wraps stand: in the middle of a button, and at the left of a link or a row's action. */
  align?: 'left' | 'center' | 'right';
  busy?: boolean;
  onPress: () => void;
};

/** A button with words, and a symbol in front of them if it has one. While its action runs it is `busy`: dimmed, and no second tap counts. */
export function Button({
  label,
  spoken = label,
  symbol,
  variant = 'primary',
  align = variant === 'link' || variant === 'quiet' ? 'left' : 'center',
  busy = false,
  onPress,
}: ButtonProps) {
  const { box, tone, symbolRole, role } = VARIANTS[variant];
  const isPlain = variant === 'link' || variant === 'quiet';
  const words = (
    <Text
      size={isPlain ? 'body' : 'button'}
      weight={variant === 'link' ? 'regular' : 'semibold'}
      tone={tone}
      align={align}
    >
      {label}
    </Text>
  );
  return (
    <Pressable
      accessibilityRole={role}
      // Without a label of its own, Android keeps „busy“ as the button's name after the action ended.
      accessibilityLabel={spoken}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      className={`rounded-md ${box} ${busy ? 'opacity-50' : ''}`}
      style={[styles.button, isPlain ? styles.plain : styles.box, symbol && styles.withSymbol]}
    >
      {symbol && <Icon symbol={symbol} size={18} role={symbolRole} />}
      {symbol ? <View style={styles.shrink}>{words}</View> : words}
    </Pressable>
  );
}

/**
 * Buttons side by side over the whole width. One that needs the width stands alone: a long label, or a
 * large text. `equal` buttons are all as wide while they stand together.
 */
export function ButtonRow({ buttons, equal = false }: { buttons: readonly ButtonProps[]; equal?: boolean }) {
  const large = useLargeText();
  return (
    <View style={styles.row}>
      {buttons.map((button) => (
        <View key={button.label} style={[styles.cell, equal && { flexBasis: large ? '100%' : '40%' }]}>
          <Button {...button} />
        </View>
      ))}
    </View>
  );
}

/** One of the next actions in a list: its symbol and its words, over the whole width. The first one is the main one. */
export function ListAction({
  label,
  symbol,
  main,
  busy,
  onPress,
}: {
  label: string;
  symbol: SymbolName;
  main: boolean;
  /** An action of the list runs, or none may start yet: dimmed, and no tap counts. */
  busy: boolean;
  onPress: () => void;
}) {
  const { box, tone, role } = VARIANTS[main ? 'primary' : 'outline'];
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      className={`rounded-md ${box} ${busy ? 'opacity-50' : ''}`}
      style={[styles.button, styles.box, styles.listAction]}
    >
      <Icon symbol={symbol} size={20} role={main ? 'primary-foreground' : 'foreground'} />
      <View style={styles.words}>
        <Text weight="semibold" tone={tone}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    minWidth: 48,
    maxWidth: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  box: { paddingHorizontal: 16 },
  plain: { paddingHorizontal: 8 },
  listAction: { flexDirection: 'row', justifyContent: 'flex-start', gap: 12 },
  words: { flex: 1 },
  withSymbol: { flexDirection: 'row', gap: 8, paddingHorizontal: 12 },
  shrink: { flexShrink: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cell: { flexGrow: 1, maxWidth: '100%' },
});
