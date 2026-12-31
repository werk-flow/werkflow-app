import { useState, type Ref } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text as NativeText,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputProps,
} from 'react-native';
import { DictationRow } from '@/components/ui/dictation-row';
import { useFieldFocus, useShowPart, useTyping, type FieldHandle } from '@/components/ui/form-scroll';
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
  ref?: Ref<FieldHandle>;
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
  const { field, control } = useFieldFocus<TextInputInstance>(ref, 'text');
  const [focused, setFocused] = useState(false);
  const typing = useTyping();
  const showPart = useShowPart();
  // React Native writes a changed defaultValue back to the keyboard. Freeze it for this input's
  // lifetime. Lock and unlock mount a new input, and the old one reports no blur.
  const [snapshot, setSnapshot] = useState({ editable, initial });
  const [typed, setTyped] = useState(initial);
  if (editable !== snapshot.editable) {
    setSnapshot({ editable, initial });
    setFocused(false);
    setTyped(initial);
  }
  const [shown, setShown] = useState(false);
  const ring = useRoleColor('ring');
  // iOS takes this colour for the cursor and pales it behind the text. Android paints it as it is.
  const selection = useRoleColor(Platform.OS === 'ios' ? 'ring' : 'selection');
  const isPassword = kind === 'password';
  const settings: TextInputProps = KINDS[kind];
  // A field of a few sentences also takes them spoken.
  const lines = settings.multiline === true;
  const limit = maxLength || settings.maxLength;
  const isCopied = lines && Platform.OS === 'ios';
  const border = focused ? 'border-ring' : error ? 'border-destructive' : 'border-input';
  // Remount on lock and unlock so an in-flight keyboard event cannot replace a failed save's snapshot.
  const input = (
    <TextInput
      key={editable ? 'editing' : 'locked'}
      editable={editable}
      {...settings}
      {...(placeholder && { placeholder })}
      {...(limit && { maxLength: limit })}
      {...(submit && { returnKeyType: submit, submitBehavior: 'submit' })}
      ref={control}
      defaultValue={snapshot.initial}
      onChangeText={(value) => {
        if (isCopied) setTyped(value);
        // A refused form holds the page at the marked label. A growing text needs it at the cursor.
        if (lines) showPart(null);
        onChange(value);
      }}
      onFocus={() => {
        setFocused(true);
        if (lines && field.current && control.current)
          typing({ whole: field.current, text: control.current });
      }}
      onBlur={() => {
        setFocused(false);
        typing(null);
      }}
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
        lines ? styles.lines : styles.line,
        isCopied ? StyleSheet.absoluteFill : focused && (lines ? styles.focusedLines : styles.focusedInput),
      ]}
    />
  );
  return (
    <View ref={field} collapsable={false} style={styles.field}>
      {/* A screen reader reads the label with the field, so it skips the one above it. */}
      <View aria-hidden>
        <Text weight="medium">
          {label}
          {!optional && <Text tone="quiet"> *</Text>}
        </Text>
      </View>
      <View
        className={`rounded-md bg-background ${border}`}
        style={[styles.box, lines && styles.linesBox, focused && styles.focused]}
      >
        {isCopied ? (
          <View style={focused && styles.focusedLines}>
            {/* On an iPhone, React Native 0.88 never measures what is typed into a field that opened empty. This
                unseen copy gives the field its height. The space at the end counts a new line still empty. */}
            <NativeText aria-hidden className="font-sans" style={[styles.input, styles.lines, styles.copy]}>
              {`${typed || placeholder || settings.placeholder || ''} `}
            </NativeText>
            {input}
          </View>
        ) : (
          input
        )}
        {lines && (
          <View style={focused && styles.focusedFoot}>
            <DictationRow label={label} editable={editable} input={control} limit={limit} />
          </View>
        )}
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
  // The microphone's row stands under the text, which keeps the whole width.
  linesBox: { flexDirection: 'column', alignItems: 'stretch' },
  input: { alignSelf: 'stretch', fontSize: 16, paddingHorizontal: 12, paddingVertical: 10 },
  line: { flex: 1 },
  // With the microphone's row an empty field is 96 points high. The text grows line by line.
  lines: { minHeight: 48, textAlignVertical: 'top' },
  copy: { opacity: 0 },
  focusedInput: { margin: -1 },
  focusedLines: { marginHorizontal: -1, marginTop: -1 },
  focusedFoot: { marginHorizontal: -1, marginBottom: -1 },
  eye: { width: 48, minHeight: 46, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
});
