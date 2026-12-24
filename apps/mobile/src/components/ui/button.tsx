import { Pressable, StyleSheet } from 'react-native';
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
  align = 'left',
  busy = false,
  onPress,
}: {
  label: string;
  variant?: keyof typeof VARIANTS;
  /** Where the lines of a label that wraps stand. */
  align?: 'left' | 'right';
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

const styles = StyleSheet.create({
  button: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center', paddingVertical: 8 },
  box: { paddingHorizontal: 16 },
  link: { paddingHorizontal: 8 },
});
