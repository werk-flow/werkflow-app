import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const FONTS = resolve(__dirname, '../../fonts');

/** The roles next/font wires in app/layout.tsx: the variable, the font's file, its stand-in. */
const ROLES = [
  { variable: '--font-text', file: 'text.woff2', weight: '400 600', fallback: 'Text Fallback' },
  { variable: '--font-title', file: 'heading.woff2', weight: '600', fallback: 'Heading Fallback' },
  { variable: '--font-number', file: 'heading.woff2', weight: '600', fallback: 'Figure Fallback' },
] as const;

/** The app's fonts from the files it ships. Without them the page stands in its fallback faces. */
export function appFonts(arrived = true): string {
  const faces = ROLES.map(({ variable, file, weight }) => {
    const data = readFileSync(join(FONTS, file)).toString('base64');
    return `@font-face { font-family: '${variable}'; font-weight: ${weight}; src: url(data:font/woff2;base64,${data}); }`;
  });
  const roles = ROLES.map(
    ({ variable, fallback }) => `${variable}: ${arrived ? `'${variable}', ` : ''}'${fallback}', sans-serif;`,
  );
  return `${arrived ? faces.join(' ') : ''} :root { ${roles.join(' ')} }`;
}
