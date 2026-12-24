import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { getOptionalSupabaseUrl } from '@/lib/env/public';
import { PressFeedback } from '@/components/ui/banner';
import './globals.css';

// Three families in two files (fonts/build.py): the figures ride in the heading file, so a cold
// start loads two fonts. `optional` keeps the page still: a font that misses the first paint is not
// used until the app loads again, and the fallback faces in globals.css, which take each family's
// widths and heights, stand in for it. Every font preloads. One that does not gets an address of its
// own, and a screen that uses it first would load it too late and keep the fallback.
const textFont = localFont({
  src: '../fonts/text.woff2',
  variable: '--font-text',
  weight: '400 700',
  display: 'optional',
  adjustFontFallback: false,
  fallback: ['Text Fallback', 'system-ui', 'sans-serif'],
});

const headingFont = localFont({
  src: '../fonts/heading.woff2',
  variable: '--font-title',
  weight: '600',
  display: 'optional',
  adjustFontFallback: false,
  fallback: ['Heading Fallback', 'system-ui', 'sans-serif'],
});

const figureFont = localFont({
  src: '../fonts/heading.woff2',
  variable: '--font-number',
  weight: '600',
  display: 'optional',
  adjustFontFallback: false,
  fallback: ['Figure Fallback', 'system-ui', 'sans-serif'],
});

export const metadata: Metadata = {
  title: 'WerkFlow',
  description: 'Aufträge, Einsätze und Zeiten deines SHK-Betriebs',
  icons: {
    icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const supabaseUrl = getOptionalSupabaseUrl();

  return (
    // The font variables sit on <html>: Tailwind declares --font-sans on :root, where
    // var(--font-text) must already resolve, or every element falls back to system-ui.
    <html lang="de" className={`${textFont.variable} ${headingFont.variable} ${figureFont.variable}`}>
      <head>
        {supabaseUrl && (
          <>
            <link rel="dns-prefetch" href={supabaseUrl} />
            <link rel="preconnect" href={supabaseUrl} crossOrigin="anonymous" />
          </>
        )}
      </head>
      <body className="min-h-dvh bg-background text-foreground antialiased">
        <PressFeedback />
        {children}
      </body>
    </html>
  );
}
