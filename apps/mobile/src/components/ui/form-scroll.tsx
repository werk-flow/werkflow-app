import {
  createContext,
  useCallback,
  useContext,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type Ref,
} from 'react';
import {
  AccessibilityInfo,
  Keyboard,
  ScrollView,
  View,
  type ScrollViewInstance,
  type ScrollViewProps,
  type TextInputInstance,
  type ViewInstance,
} from 'react-native';
import { PendingField } from '@/components/ui/marked-fields';
import { GAP, useParts } from '@/components/ui/show-part';

const ShowPart = createContext<(part: ViewInstance | null) => void>(() => undefined);
export const useShowPart = () => useContext(ShowPart);

type Measured = Pick<ViewInstance, 'measureInWindow'>;
/** A field of several lines that has the cursor: all of it with its label, and the text alone. */
type TypedField = { whole: ViewInstance; text: Measured };
const Typing = createContext<(field: TypedField | null) => void>(() => undefined);
export const useTyping = () => useContext(Typing);

/** The height of the microphone, which stands right under the text. */
const MICROPHONE = 48;

const frameOf = (part: Measured): Promise<{ top: number; height: number }> =>
  new Promise((found) => part.measureInWindow((_x, top, _width, height) => found({ top, height })));

/**
 * Keeps what stands under the text of the typed field, such as its microphone, above the open keyboard. The
 * phone itself brings only the text there. A text too long to show with its microphone is left to it, for the
 * cursor's sake.
 */
async function showWhole(
  field: TypedField,
  page: Measured & Pick<ScrollViewInstance, 'scrollTo'>,
  content: Measured,
): Promise<void> {
  const keyboard = Keyboard.metrics();
  if (!keyboard) return;
  const [view, all, whole, text] = await Promise.all([
    frameOf(page),
    frameOf(content),
    frameOf(field.whole),
    frameOf(field.text),
  ]);
  // Android's keyboard shrinks the page, an iPhone's lies over it.
  const bottom = Math.min(view.top + view.height, keyboard.screenY);
  const room = bottom - view.top;
  const end = whole.top + whole.height;
  if (end <= bottom || text.height + MICROPHONE > room) return;
  // Its end stands a gap above the keyboard. A field taller than the room starts at the top, unless its label
  // would then push the microphone behind the keyboard: that ends a running dictation.
  const last = Math.min(end + GAP, Math.max(whole.top + room, text.top + text.height + MICROPHONE));
  page.scrollTo({ y: last - all.top - room, animated: false });
}

/** Measure against the whole content, including its padding and anything above the form. */
export function FormScroll({
  active = true,
  children,
  contentContainerStyle,
  ...props
}: ScrollViewProps & { active?: boolean }) {
  const { view, content, show, contentChanged, touched } = useParts<ScrollViewInstance, ViewInstance>();
  const typed = useRef<TypedField | null>(null);
  /** The label of the typed field may hold the page, but not push its microphone behind the keyboard. */
  const freeMicrophone = useCallback(
    (held: ReturnType<typeof contentChanged>): void => {
      if (!typed.current || (held && held !== typed.current.whole)) return;
      // The app hears of a new layout before the phone draws it, and the phone would end a scroll where the old
      // one ends. The next frame has the new one.
      requestAnimationFrame(() => {
        if (typed.current && view.current && content.current)
          void showWhole(typed.current, view.current, content.current);
      });
    },
    [view, content],
  );
  const changed = useCallback((): void => freeMicrophone(contentChanged()), [contentChanged, freeMicrophone]);
  const showPart = useCallback(
    (part: ViewInstance | null): void => {
      const held = show(part);
      // A field refused twice keeps the cursor, so nothing else tells that the page went back to its label.
      if (held) freeMicrophone(held);
    },
    [show, freeMicrophone],
  );
  const typing = useCallback(
    (field: TypedField | null): void => {
      typed.current = field;
      changed();
    },
    [changed],
  );
  const pending = useRef<symbol | null>(null);
  useLayoutEffect(() => {
    if (!active) {
      pending.current = null;
      show(null);
      return;
    }
    // iOS changes the scroll inset when the keyboard opens, without resizing the view.
    const keyboard = Keyboard.addListener('keyboardDidShow', changed);
    return () => keyboard.remove();
  }, [active, changed, show]);
  return (
    <ScrollView
      {...props}
      ref={view}
      onLayout={changed}
      onTouchStart={() => {
        pending.current = null;
        touched();
      }}
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ flexGrow: 1 }}
    >
      {/* What is shorter than the page, as over an iPhone's keyboard, grows without a change of the content size. */}
      <View ref={content} collapsable={false} onLayout={changed} style={contentContainerStyle}>
        <PendingField value={active ? pending : null}>
          <Typing value={typing}>
            <ShowPart value={showPart}>{children}</ShowPart>
          </Typing>
        </PendingField>
      </View>
    </ScrollView>
  );
}

export type FieldHandle = { focus: () => void };

/** Scroll the label and error with the field, but give focus to the control itself. */
export function useFieldFocus<Control extends TextInputInstance | ViewInstance>(
  ref: Ref<FieldHandle> | undefined,
  kind: 'text' | 'choice',
) {
  const field = useRef<ViewInstance>(null);
  const control = useRef<Control>(null);
  const show = useShowPart();
  useImperativeHandle(
    ref,
    () => ({
      focus() {
        const target = control.current;
        if (!target) return;
        if (kind === 'choice') Keyboard.dismiss();
        show(field.current ?? target);
        if (kind === 'text') target.focus();
        AccessibilityInfo.sendAccessibilityEvent(target, 'focus');
      },
    }),
    [kind, show],
  );
  return { field, control };
}
