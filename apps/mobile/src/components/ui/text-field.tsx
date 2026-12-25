import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputProps,
} from 'react-native';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useRoleColor } from '@/role-color';

/**
 * What a field takes. The kind brings the keyboard and the name under which password managers and the
 * phone's own autofill know the field.
 */
const KINDS = {
  email: { autoComplete: 'username', inputMode: 'email', placeholder: 'beispiel@firma.de' },
  password: { autoComplete: 'current-password' },
} as const satisfies Record<string, TextInputProps>;

export type TextFieldHandle = { focus: () => void };

/**
 * A labelled field with its problem under it. The password form hides its text until the eye is tapped.
 * It is only read: the phone holds the text and `onChange` tells it, but nothing writes it back. While
 * the app lags behind the keyboard, its own copy is old and would replace what was typed since.
 */
export function TextField({
  ref,
  label,
  kind,
  onChange,
  error,
  submit,
  onSubmit,
}: {
  ref?: Ref<TextFieldHandle>;
  label: string;
  kind: keyof typeof KINDS;
  onChange: (value: string) => void;
  error?: string | undefined;
  /** What the keyboard's own button does: go to the `next` field, or `go`, which sends the form. */
  submit: 'next' | 'go';
  onSubmit: () => void;
}) {
  const input = useRef<TextInputInstance>(null);
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus() }), []);
  const ring = useRoleColor('ring');
  const isPassword = kind === 'password';
  const border = focused ? 'border-ring' : error ? 'border-destructive' : 'border-input';
  return (
    <View style={styles.field}>
      {/* A screen reader reads the label with the field, so it skips the one above it. */}
      <View aria-hidden>
        <Text weight="medium">
          {label}
          <Text tone="quiet"> *</Text>
        </Text>
      </View>
      <View className={`rounded-md bg-background ${border}`} style={[styles.box, focused && styles.focused]}>
        <TextInput
          {...KINDS[kind]}
          ref={input}
          onChangeText={onChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          accessibilityLabel={`${label}, Pflichtfeld`}
          accessibilityHint={error}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry={isPassword && !shown}
          returnKeyType={submit}
          submitBehavior={submit === 'next' ? 'submit' : 'blurAndSubmit'}
          onSubmitEditing={onSubmit}
          placeholderTextColor={useRoleColor('muted-foreground')}
          cursorColor={ring}
          selectionColor={ring}
          className="font-sans text-foreground"
          style={[styles.input, focused && styles.focusedInput]}
        />
        {isPassword && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? 'Passwort verbergen' : 'Passwort anzeigen'}
            onPress={() => setShown(!shown)}
            // The field's lines take 2 of the 48 points.
            hitSlop={{ top: 1, bottom: 1 }}
            className="rounded-md active:bg-muted"
            style={styles.eye}
          >
            <Icon symbol={shown ? 'eye-off' : 'eye'} size={16} role="muted-foreground" />
          </Pressable>
        )}
      </View>
      {error && <Text tone="danger">{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  box: { minHeight: 48, flexDirection: 'row', alignItems: 'center', borderWidth: 1 },
  // The line doubles inward, so nothing moves.
  focused: { borderWidth: 2 },
  input: { flex: 1, alignSelf: 'stretch', fontSize: 16, paddingHorizontal: 12, paddingVertical: 10 },
  focusedInput: { marginHorizontal: -1, marginVertical: -1 },
  eye: { width: 48, minHeight: 46, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
});
