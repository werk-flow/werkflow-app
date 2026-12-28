import type { ReactNode } from 'react';
import { Text as NativeText, Platform, StyleSheet, useWindowDimensions } from 'react-native';

const TONES = {
  default: 'text-foreground',
  quiet: 'text-muted-foreground',
  link: 'text-primary-text',
  danger: 'text-destructive',
  info: 'text-info-soft-foreground',
  running: 'text-ongoing-soft-foreground',
  waiting: 'text-warning-soft-foreground',
  problem: 'text-destructive-soft-foreground',
  open: 'text-neutral-soft-foreground',
  done: 'text-success-soft-foreground',
  parked: 'text-parked-soft-foreground',
  onPrimary: 'text-primary-foreground',
  bar: 'text-sidebar-foreground',
  barCurrent: 'text-sidebar-accent-foreground',
};
/** Only a weight whose font file app.config.ts builds in: a phone draws any other one as its neighbour. */
const WEIGHTS = {
  regular: 'font-sans',
  medium: 'font-sans font-medium',
  semibold: 'font-sans font-semibold',
};

/**
 * A text in WerkFlow's font. It owns family, weight, size and colour and takes no class or style: a
 * `View` around it places it. It grows with the text size the reader set on the phone.
 */
export function Text({
  size = 'body',
  weight = 'regular',
  tone = 'default',
  align = 'left',
  selectable = false,
  children,
}: {
  size?: 'body' | 'hint' | 'button' | 'bar';
  weight?: keyof typeof WEIGHTS;
  tone?: keyof typeof TONES;
  /** Where the lines of a text that wraps stand. */
  align?: 'left' | 'center' | 'right';
  selectable?: boolean;
  children: ReactNode;
}) {
  return (
    <NativeText
      selectable={selectable}
      className={`${WEIGHTS[weight]} ${TONES[tone]}`}
      style={[styles[size], { textAlign: align }]}
    >
      {children}
    </NativeText>
  );
}

/** A heading, which a screen reader can jump to: the header's title, the title of a page, of a section in it or of a card. */
export function Heading({
  size,
  children,
}: {
  size: 'header' | 'page' | 'section' | 'card';
  children: ReactNode;
}) {
  const { fontScale } = useWindowDimensions();
  const fontsLine = Platform.OS === 'android' && fontScale > 1;
  return (
    <NativeText
      accessibilityRole="header"
      // Twice this size, a single word such as „Arbeitsnachweis“ is wider than the phone and breaks inside.
      {...(size === 'page' && { maxFontSizeMultiplier: 1.5 })}
      className="font-heading font-semibold text-foreground"
      style={[styles[size], !fontsLine && lines[size]]}
    >
      {children}
    </NativeText>
  );
}

/** The one number a page is about, in the web's font for figures (components/ui/figure.ts). */
export function KeyFigure({ children }: { children: string }) {
  return (
    <NativeText className="font-figure font-bold text-foreground" style={styles.figure}>
      {children}
    </NativeText>
  );
}

// The web's text steps on a phone (app/globals.css, `--text-*`).
const styles = StyleSheet.create({
  bar: { fontSize: 11, lineHeight: 16.5 },
  hint: { fontSize: 12, lineHeight: 16 },
  button: { fontSize: 14, lineHeight: 20 },
  body: { fontSize: 15, lineHeight: 20 },
  header: { fontSize: 17, letterSpacing: -0.2 },
  section: { fontSize: 14 },
  card: { fontSize: 20, letterSpacing: -0.2 },
  page: { fontSize: 24, letterSpacing: -0.3 },
  figure: { fontSize: 26, lineHeight: 32 },
});

// Android enlarges a large size less than a small one, and the line height as if it were a size. An enlarged
// title's line would grow less than its letters and cut them, so there it takes the font's own. React Native
// sends no style that is only `undefined` to a title already drawn, so the line is a style to leave out.
const lines = StyleSheet.create({
  header: { lineHeight: 28 },
  section: { lineHeight: 20 },
  card: { lineHeight: 26 },
  page: { lineHeight: 32 },
});
