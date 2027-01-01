import { useIsFocused } from 'expo-router';
import {
  createContext,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  AccessibilityInfo,
  Linking,
  Platform,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type TextInputInstance,
} from 'react-native';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { dictation } from '@/dictation/phone-dictation';
import { isBusy, type DictationField, type DictationRow as Row } from '@/dictation/session';
import {
  dictateInto,
  BLOCKED_BEFORE_IOS_26,
  DICTATION_MESSAGES,
  DOWNLOAD_GERMAN,
  DROP_WORDS,
  endDictation,
  INSERT_WORDS,
  refusedWords,
  TRY_AGAIN,
} from '@/dictation-messages';
import { CANCEL } from '@/messages';
import { OPEN_SETTINGS } from '@/report-messages';

function messageOf(row: Row): string {
  if (row.at === 'words') return refusedWords(row.why);
  if (row.at === 'blocked' && Platform.OS === 'ios' && Number.parseInt(Platform.Version, 10) < 26)
    return BLOCKED_BEFORE_IOS_26;
  return DICTATION_MESSAGES[row.at];
}

type Step = { label: string; onPress: () => void };
/** What the person can do about what the row says. */
function stepsOf(row: Row, field: DictationField): readonly Step[] {
  switch (row.at) {
    case 'starting':
    case 'listening':
    case 'finishing':
      return [{ label: CANCEL, onPress: () => dictation.cancel(field) }];
    case 'modelMissing':
      return [{ label: DOWNLOAD_GERMAN, onPress: () => dictation.download(field) }];
    case 'downloadFailed':
      return [{ label: TRY_AGAIN, onPress: () => dictation.download(field) }];
    case 'blocked':
      return [{ label: OPEN_SETTINGS, onPress: () => void Linking.openSettings() }];
    case 'refused':
    case 'nothingHeard':
    case 'interrupted':
    case 'failed':
      return [{ label: TRY_AGAIN, onPress: () => dictation.tap(field) }];
    case 'words':
      return [
        { label: INSERT_WORDS, onPress: () => dictation.insertWords(field) },
        { label: DROP_WORDS, onPress: () => dictation.dropWords(field) },
      ];
    case 'asking':
    case 'downloading':
    case 'ready':
    case 'addKeyboard':
    case 'dictationOff':
    case 'notAvailable':
      return [];
  }
}

const FieldOfForm = createContext<((label: string) => DictationField) | null>(null);
/**
 * Around a form that hides a multi-line field and shows it again, as another answer needs it. Words the field
 * refused then wait like the text the form keeps, until the form closes. Each label stands for one field.
 */
export function DictationForm({ children }: { children: ReactNode }) {
  const [fields] = useState(() => new Map<string, DictationField>());
  const [fieldOf] = useState(() => (label: string) => {
    const field = fields.get(label) ?? { current: null };
    fields.set(label, field);
    return field;
  });
  useLayoutEffect(() => () => fields.forEach(dictation.leave), [fields]);
  return <FieldOfForm value={fieldOf}>{children}</FieldOfForm>;
}

/**
 * The microphone and what it has to say, under the text of a multi-line field (text-field.tsx). The row is
 * there from the start, so nothing jumps, and grows with a long message. What a touch means is decided in
 * dictation/session.ts; here a tap and a hold are only told apart from a scroll by who ends the touch.
 */
export function DictationRow({
  label,
  editable,
  input,
  limit,
}: {
  label: string;
  editable: boolean;
  input: RefObject<TextInputInstance | null>;
  limit: number | undefined;
}) {
  const fieldOf = useContext(FieldOfForm);
  const [field] = useState<DictationField>(() => fieldOf?.(label) ?? { current: null });
  const row = useSyncExternalStore(dictation.subscribe, () => dictation.row(field));
  const focused = useIsFocused();
  const usable = focused && editable;
  useImperativeHandle(field, () => ({ input, limit }), [input, limit]);
  useLayoutEffect(() => {
    if (!usable) dictation.cancel(field);
  }, [usable, field]);
  useLayoutEffect(
    () => () => {
      if (fieldOf) dictation.hide(field);
      else dictation.leave(field);
    },
    [field, fieldOf],
  );

  const message = row && messageOf(row);
  useEffect(() => {
    if (message && focused) AccessibilityInfo.announceForAccessibility(message);
  }, [message, focused]);
  const spoken = row?.at === 'words' ? row.words : row && 'heard' in row ? row.heard : '';
  // While the form saves, or the words are on their way into the field, no step may start.
  const waits = !usable || isBusy(row);
  return (
    <View style={styles.row}>
      {/* It looks like the lower half of the field, so a touch there starts typing. */}
      <View
        onStartShouldSetResponder={() => usable}
        onResponderRelease={() => input.current?.focus()}
        style={styles.said}
      >
        {message && (
          <View style={styles.message}>
            <Text>{message}</Text>
          </View>
        )}
        {row &&
          stepsOf(row, field).map((step) => (
            <Button key={step.label} variant="quiet" busy={waits} {...step} />
          ))}
        {spoken !== '' && (
          <View style={styles.heard}>
            <Text tone="quiet">{spoken}</Text>
          </View>
        )}
      </View>
      <Microphone label={label} field={field} row={row} usable={usable} />
    </View>
  );
}

/** Takes the touch itself: a `Pressable` tells neither who ended a touch nor that a finger slid off and back. */
function Microphone({
  label,
  field,
  row,
  usable,
}: {
  label: string;
  field: DictationField;
  row: Row | undefined;
  usable: boolean;
}) {
  const down = useRef(0);
  const [pressed, setPressed] = useState(false);
  const listens = row?.at === 'listening';
  const runs = listens || row?.at === 'starting';
  // The last words are on their way, or refused ones wait for a decision.
  const off = !usable || row?.at === 'finishing' || row?.at === 'words';
  const tap = () => {
    if (!off) dictation.tap(field);
  };
  /** By the phone's own clock: a busy app hears of a quick tap late. */
  const lift = (event: GestureResponderEvent, end: typeof dictation.release) => {
    setPressed(false);
    end(field, event.nativeEvent.timestamp - down.current);
  };
  return (
    <View
      accessible
      focusable={!off}
      accessibilityRole="button"
      accessibilityLabel={runs ? endDictation(label) : dictateInto(label)}
      accessibilityState={{ disabled: off }}
      // A screen reader's activation arrives here, on the iPhone and on Android.
      onAccessibilityTap={tap}
      onClick={tap}
      onStartShouldSetResponder={() => !off}
      onResponderGrant={(event) => {
        down.current = event.nativeEvent.timestamp;
        setPressed(true);
        dictation.press(field);
      }}
      onResponderRelease={(event) => lift(event, dictation.release)}
      onResponderTerminate={(event) => lift(event, dictation.taken)}
      className={off ? 'opacity-50' : ''}
      style={styles.microphone}
    >
      {/* On Android a ground that comes later has square corners, so the field's own is there from the start. */}
      <View className={`rounded-md ${pressed || runs ? 'bg-muted' : 'bg-background'}`} style={styles.ground}>
        <Icon symbol={listens ? 'square' : 'mic'} size={20} role={runs ? 'primary-text' : 'foreground'} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // The microphone stays under the finger while the words beside it grow.
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  said: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    minHeight: 48,
    paddingLeft: 12,
  },
  message: { flexShrink: 1, maxWidth: '100%', paddingVertical: 8 },
  heard: { width: '100%', paddingBottom: 8 },
  microphone: { width: 48, height: 48, padding: 4 },
  // Smaller than what takes the touch, so its colour leaves the field's lines free.
  ground: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
