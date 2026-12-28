import { createContext, useContext, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';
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
import { useParts } from '@/components/ui/show-part';

const ShowPart = createContext<(part: ViewInstance | null) => void>(() => undefined);
export const useShowPart = () => useContext(ShowPart);

/** Measure against the whole content, including its padding and anything above the form. */
export function FormScroll({
  active = true,
  children,
  contentContainerStyle,
  ...props
}: ScrollViewProps & { active?: boolean }) {
  const { view, content, show, contentChanged, touched } = useParts<ScrollViewInstance, ViewInstance>();
  const pending = useRef<symbol | null>(null);
  useLayoutEffect(() => {
    if (!active) {
      pending.current = null;
      return show(null);
    }
    // iOS changes the scroll inset when the keyboard opens, without resizing the view.
    const keyboard = Keyboard.addListener('keyboardDidShow', contentChanged);
    return () => keyboard.remove();
  }, [active, contentChanged, show]);
  return (
    <ScrollView
      {...props}
      ref={view}
      onContentSizeChange={contentChanged}
      onLayout={contentChanged}
      onTouchStart={() => {
        pending.current = null;
        touched();
      }}
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ flexGrow: 1 }}
    >
      <View ref={content} collapsable={false} style={contentContainerStyle}>
        <PendingField value={active ? pending : null}>
          <ShowPart value={show}>{children}</ShowPart>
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
