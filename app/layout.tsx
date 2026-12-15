import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { getOptionalSupabaseUrl } from '@/lib/env/public';
import { PressFeedback } from '@/components/ui/banner';
import './globals.css';

// Three families in two files (fonts/build.py): the figures ride in the heading file, so a cold
// start loads two fonts. The fallback faces in globals.css take each family's widths and heights,
// so a font that arrives late moves nothing.
const textFont = localFont({
  src: '../fonts/text.woff2',
  variable: '--font-text',
  weight: '400 600',
  adjustFontFallback: false,
  fallback: ['Text Fallback', 'system-ui', 'sans-serif'],
});

const headingFont = localFont({
  src: '../fonts/heading.woff2',
  variable: '--font-title',
  weight: '600',
  adjustFontFallback: false,
  fallback: ['Heading Fallback', 'system-ui', 'sans-serif'],
});

const figureFont = localFont({
  src: '../fonts/heading.woff2',
  variable: '--font-number',
  weight: '600',
  // The heading font already preloads this file.
  preload: false,
  adjustFontFallback: false,
  fallback: ['Figure Fallback', 'system-ui', 'sans-serif'],
});

export const metadata: Metadata = {
  title: 'WerkFlow',
  description: 'WerkFlow Dashboard-Zugriff',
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
