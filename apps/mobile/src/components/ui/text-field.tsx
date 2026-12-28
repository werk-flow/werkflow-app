import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import {
  Platform,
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
  email: {
    autoComplete: 'username',
    inputMode: 'email',
    placeholder: 'beispiel@firma.de',
    autoCapitalize: 'none',
    autoCorrect: false,
  },
  password: { autoComplete: 'current-password', autoCapitalize: 'none', autoCorrect: false },
  search: { autoComplete: 'off', inputMode: 'search', autoCapitalize: 'none', autoCorrect: false },
  /** The first letter typed replaces the time that stands there. */
  time: { autoComplete: 'off', inputMode: 'numeric', selectTextOnFocus: true, maxLength: 5 },
  /** A few sentences. Its keyboard's button starts a new line. */
  reason: {
    autoComplete: 'off',
    multiline: true,
    maxLength: 2000,
    placeholder: 'Was soll korrigiert werden?',
  },
  day: {
    autoComplete: 'off',
    inputMode: 'numeric',
    selectTextOnFocus: true,
    maxLength: 10,
    placeholder: 'TT.MM.JJJJ',
  },
  number: { autoComplete: 'off', inputMode: 'decimal', maxLength: 20 },
  /** Between the two steps of a quantity-stepper.tsx. */
  quantity: { autoComplete: 'off', inputMode: 'decimal', maxLength: 20, textAlign: 'center' },
  line: { autoComplete: 'off' },
  /** A few sentences. Its keyboard's button starts a new line. */
  lines: { autoComplete: 'off', multiline: true },
} as const satisfies Record<string, TextInputProps>;

const SUBMIT_BEHAVIORS = { next: 'submit', go: 'blurAndSubmit' } as const;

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
  initial,
  editable = true,
  optional = false,
  maxLength,
  placeholder,
  onChange,
  error,
  submit,
  onSubmit,
}: {
  ref?: Ref<TextFieldHandle>;
  label: string;
  kind: keyof typeof KINDS;
  /** What stands in the field when it opens, locks or unlocks. */
  initial?: string | undefined;
  /** False while what stands in the field is being saved. */
  editable?: boolean;
  optional?: boolean;
  maxLength?: number;
  placeholder?: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  /** What the keyboard's own button does, if it has one: go to the `next` field, or `go`, which sends the form. */
  submit?: 'next' | 'go';
  onSubmit?: () => void;
}) {
  const input = useRef<TextInputInstance>(null);
  const [focused, setFocused] = useState(false);
  // React Native writes a changed defaultValue back to the keyboard. Freeze it for this input's
  // lifetime. Lock and unlock mount a new input, and the old one reports no blur.
  const [snapshot, setSnapshot] = useState({ editable, initial });
  if (editable !== snapshot.editable) {
    setSnapshot({ editable, initial });
    setFocused(false);
  }
  const [shown, setShown] = useState(false);
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus() }), []);
  const ring = useRoleColor('ring');
  // iOS takes this colour for the cursor and pales it behind the text. Android paints it as it is.
  const selection = useRoleColor(Platform.OS === 'ios' ? 'ring' : 'selection');
  const isPassword = kind === 'password';
  const border = focused ? 'border-ring' : error ? 'border-destructive' : 'border-input';
  return (
    <View style={styles.field}>
      {/* A screen reader reads the label with the field, so it skips the one above it. */}
      <View aria-hidden>
        <Text weight="medium">
          {label}
          {!optional && <Text tone="quiet"> *</Text>}
        </Text>
      </View>
      <View className={`rounded-md bg-background ${border}`} style={[styles.box, focused && styles.focused]}>
        {/* Remount on lock and unlock so an in-flight keyboard event cannot replace a failed save's snapshot. */}
        <TextInput
          key={editable ? 'editing' : 'locked'}
          editable={editable}
          {...KINDS[kind]}
          {...(placeholder && { placeholder })}
          {...(maxLength && { maxLength })}
          {...(submit && { returnKeyType: submit, submitBehavior: SUBMIT_BEHAVIORS[submit] })}
          ref={input}
          defaultValue={snapshot.initial}
          onChangeText={onChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          accessibilityLabel={optional ? label : `${label}, Pflichtfeld`}
          accessibilityHint={error}
          secureTextEntry={isPassword && !shown}
          onSubmitEditing={onSubmit}
          placeholderTextColor={useRoleColor('muted-foreground')}
          cursorColor={ring}
          selectionColor={selection}
          className="font-sans text-foreground"
          style={[
            styles.input,
            (kind === 'lines' || kind === 'reason') && styles.lines,
            focused && styles.focusedInput,
          ]}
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
  lines: { minHeight: 96, textAlignVertical: 'top' },
  focusedInput: { marginHorizontal: -1, marginVertical: -1 },
  eye: { width: 48, minHeight: 46, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
});
