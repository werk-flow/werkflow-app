import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, type SymbolName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';

const VARIANTS = {
  /** The one filled action of a screen. */
  primary: { box: 'bg-primary active:bg-primary-active', tone: 'onPrimary', role: 'button' },
  outline: { box: 'border border-border bg-background active:bg-muted', tone: 'default', role: 'button' },
  /** Ends or deletes something, after a question. */
  danger: { box: 'active:bg-muted', tone: 'danger', role: 'button' },
  /** Opens a web page in the browser. */
  link: { box: 'active:bg-muted', tone: 'link', role: 'link' },
} as const;

/** A button with words. While its action runs it is `busy`: dimmed, and no second tap counts. */
export function Button({
  label,
  variant = 'primary',
  align = variant === 'link' ? 'left' : 'center',
  busy = false,
  onPress,
}: {
  label: string;
  variant?: keyof typeof VARIANTS;
  /** Where the lines of a label that wraps stand: in the middle of a button, and at the left of a link. */
  align?: 'left' | 'center' | 'right';
  busy?: boolean;
  onPress: () => void;
}) {
  const { box, tone, role } = VARIANTS[variant];
  return (
    <Pressable
      accessibilityRole={role}
      // Without a label of its own, Android keeps „busy“ as the button's name after the action ended.
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      className={`rounded-md ${box} ${busy ? 'opacity-50' : ''}`}
      style={[styles.button, variant === 'link' ? styles.link : styles.box]}
    >
      <Text
        size={variant === 'link' ? 'body' : 'button'}
        weight={variant === 'link' ? 'regular' : 'semibold'}
        tone={tone}
        align={align}
      >
        {label}
      </Text>
    </Pressable>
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
  button: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center', paddingVertical: 8 },
  box: { paddingHorizontal: 16 },
  link: { paddingHorizontal: 8 },
  listAction: { flexDirection: 'row', justifyContent: 'flex-start', gap: 12 },
  words: { flex: 1 },
});
