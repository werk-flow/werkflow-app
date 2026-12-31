import { mock } from 'bun:test';
import { act, type ReactNode, type Ref } from 'react';
import type { PadHandle } from './ui/signature-pad';
import { createRoot } from 'react-dom/client';

/** A text host for mounted phone screens with the native controls doubled. */
export function textHost() {
  const messages = new Set<Text>();
  const add = (node: Text) => messages.add(node);
  const noop = () => undefined;
  const ownerDocument = {
    addEventListener: noop,
    defaultView: { HTMLIFrameElement: class {} },
    createTextNode: (text: string) => ({ nodeValue: text }),
  };
  const body = {
    nodeType: 1,
    tagName: 'DIV',
    ownerDocument,
    addEventListener: noop,
    appendChild: add,
    insertBefore: add,
    removeChild: (node: Text) => messages.delete(node),
  };
  Object.assign(globalThis, { window: { document: { body } }, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(window.document.body);
  return {
    root,
    text: () => Array.from(messages, (message) => message.nodeValue).join(' '),
    close: () => {
      act(() => root.unmount());
      Reflect.deleteProperty(globalThis, 'window');
      Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
    },
  };
}

// Bun keeps the first mock's exports across test files. Both screens use the same phone.
// Expo resolves the pad once at module load, whichever screen the tests render first.
export const nativeDrawing =
  mock<(props: { ref: Ref<PadHandle>; onInk: () => void; accessibilityValue: { text: string } }) => string>();
mock.module('expo', () => ({ requireNativeView: () => nativeDrawing }));
export const buttons = new Map<string, () => void>();
export const confirm = mock(async () => true);
export const tell = mock<(notice: { message: string }) => void>();
export let systemBack: () => void;
export const words = (props: { children?: ReactNode; label?: string; message?: string }) =>
  props.children ?? props.label ?? props.message ?? null;
mock.module('react-native', () => ({
  View: words,
  ScrollView: words,
  StyleSheet: { create: Object },
  Modal: ({ children, onRequestClose }: { children: ReactNode; onRequestClose: () => void }) => {
    systemBack = onRequestClose;
    return children;
  },
  useWindowDimensions: () => ({ width: 320, height: 568, fontScale: 2 }),
  Keyboard: { dismiss: mock(), addListener: () => ({ remove: mock() }) },
  AccessibilityInfo: { announceForAccessibility: mock() },
}));
mock.module('react-native-safe-area-context', () => ({ SafeAreaView: words }));
mock.module('@/components/questions', () => ({ confirmDeletion: confirm, tell }));
mock.module('@/components/ui/text', () => ({ Text: words, Heading: words }));
mock.module('@/components/ui/button', () => ({
  // As the real one: no tap counts while it is busy.
  Button: ({ label, busy, onPress }: { label: string; busy?: boolean; onPress: () => void }) => {
    buttons.set(label, busy ? () => {} : onPress);
    return label;
  },
}));
mock.module('@/components/report-photos', () => ({
  ReportPhotos: () => null,
  ReportAttachment: ({ position }: { position: number }) => `Foto ${position}`,
}));
export function tap(label: string) {
  const button = buttons.get(label);
  if (!button) throw new Error('Missing button: ' + label);
  button();
}
