// Rule test: a status family is one colour, one glyph and one meaning, and a word belongs to one family.
// check:changed scans app/globals.css components/auftraege/status-classes.ts tests/ui-contracts/foundation-status.tsx
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  Activity,
  CalendarDays,
  Check,
  CircleDashed,
  CircleParking,
  CircleX,
  Hourglass,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StatusPill } from '@/components/ui/badge';
import { statusSamples } from '../../tests/ui-contracts/foundation-status';

const stylesheet = readFileSync(resolve(import.meta.dir, '../../app/globals.css'), 'utf8');

const GLYPHS: Readonly<Record<string, LucideIcon>> = {
  open: CircleDashed,
  planned: CalendarDays,
  running: Activity,
  waiting: Hourglass,
  done: Check,
  parked: CircleParking,
  problem: CircleX,
};

/** The shapes inside an svg, written as the stylesheet writes them. */
function shapes(svg: string): string {
  return svg
    .replace(/^.*?<svg[^>]*>|<\/svg>.*$/g, '')
    .replace(/><\/\w+>/g, '/>')
    .replaceAll('"', "'");
}

test('the stylesheet draws each family with its own Lucide icon', () => {
  const drawn = Object.fromEntries(
    [...stylesheet.matchAll(/@utility glyph-(\w+) \{\s*--glyph: url\("([^"]+)"\);\s*\}/g)].map(
      ([, name = '', url = '']) => [name, shapes(url)],
    ),
  );
  const lucide = Object.fromEntries(
    Object.entries(GLYPHS).map(([name, Icon]) => [name, shapes(renderToStaticMarkup(<Icon />))]),
  );
  expect(drawn).toEqual(lucide);
  expect(new Set(Object.values(lucide)).size).toBe(Object.keys(GLYPHS).length);
});

/** The glyph and the colours of a pill. */
function familyOf(pill: ReactNode): string {
  const classes = /class="([^"]*)"/.exec(renderToStaticMarkup(pill))?.[1]?.split(' ') ?? [];
  return classes.filter((name) => /^glyph|^bg-|^text-(?!xs$)/.test(name)).join(' ');
}

test('every pill wears one of the seven families or the quiet one', () => {
  expect([...new Set(statusSamples().map(({ pill }) => familyOf(pill)))].sort()).toEqual([
    'bg-neutral-soft text-neutral-soft-foreground',
    'glyph glyph-done bg-success-soft text-success-soft-foreground',
    'glyph glyph-open bg-neutral-soft text-neutral-soft-foreground',
    'glyph glyph-parked bg-parked-soft text-parked-soft-foreground',
    'glyph glyph-planned bg-info-soft text-info-soft-foreground',
    'glyph glyph-problem bg-destructive-soft text-destructive-soft-foreground',
    'glyph glyph-running bg-ongoing-soft text-ongoing-soft-foreground',
    'glyph glyph-waiting bg-warning-soft text-warning-soft-foreground',
  ]);
});

function wordsInTwoFamilies(samples: readonly { word: string; pill: ReactNode }[]): string[] {
  const families = new Map<string, Set<string>>();
  for (const { word, pill } of samples) {
    const key = word.toLowerCase();
    families.set(key, (families.get(key) ?? new Set()).add(familyOf(pill)));
  }
  return [...families].flatMap(([word, worn]) => (worn.size > 1 ? [word] : []));
}

test('one word has one family in every area', () => {
  // Two areas that disagree are settled in components/auftraege/status-classes.ts. One word names two
  // things: material that is back in stock, and a Nachtrag that goes back to whoever reported it.
  expect(wordsInTwoFamilies(statusSamples())).toEqual(['zurückgegeben']);
});

test('a word in two families fails', () => {
  const words = ['Abgelehnt', 'abgelehnt'];
  const [problem, quiet] = [
    <StatusPill key="problem" domain="offer" state="abgelehnt">
      {words[0]}
    </StatusPill>,
    <StatusPill key="quiet" domain="offer" state="zurueckgezogen">
      {words[1]}
    </StatusPill>,
  ];
  expect(
    wordsInTwoFamilies([
      { word: 'Abgelehnt', pill: problem },
      { word: 'abgelehnt', pill: quiet },
    ]),
  ).toEqual(['abgelehnt']);
});
