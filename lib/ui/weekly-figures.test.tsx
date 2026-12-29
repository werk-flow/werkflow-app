import { expect, expectTypeOf, test } from 'bun:test';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { WeeklyFigures } from '@/components/dashboard/weekly-figures';
import { WeeklyNumbersView } from '@/components/kennzahlen/weekly-numbers-view';
import type { WeeklyNumbers } from '@/lib/weekly-numbers/format';
import type { readWeeklyOutcomeNumbers } from '@/lib/weekly-numbers/reads';

const quiet: WeeklyNumbers = {
  weekStart: '2026-12-28',
  lastDay: '2027-01-01',
  overdue: {
    followUps: 0,
    requestCallbacks: 0,
    maintenance: 0,
    staleRequests: 0,
    waitingHandovers: 0,
    blockerReviews: 0,
  },
  handover: { released: 0, medianWorkdays: null, withinTwoWorkdays: 0 },
  workReports: { finished: 0, withReport: 0 },
  timeCapture: { entries: 0, byEmployee: 0 },
};

const current: WeeklyNumbers = {
  ...quiet,
  overdue: {
    followUps: 1,
    requestCallbacks: 2,
    maintenance: 3,
    staleRequests: 4,
    waitingHandovers: 5,
    blockerReviews: 6,
  },
  handover: { released: 8, medianWorkdays: 1.5, withinTwoWorkdays: 5 },
  workReports: { finished: 3, withReport: 2 },
  timeCapture: { entries: 11, byEmployee: 9 },
};

const earlier = { ...quiet, weekStart: '2026-12-21', lastDay: '2026-12-27' };

function render(weeks: WeeklyNumbers[]) {
  return renderToStaticMarkup(<WeeklyFigures result={{ success: true, weeks }} />);
}

function words(html: string) {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function expectReportLink(html: string) {
  expect(html.match(/<a\b/g)).toHaveLength(1);
  expect(html).toContain('href="/kennzahlen"');
  expect(html).toContain('>Wochenzahlen<');
}

test('the only data input is the weekly reader result, with null reserved for loading', () => {
  type Input = ComponentProps<typeof WeeklyFigures>['result'];
  expectTypeOf<Input>().toEqualTypeOf<Awaited<ReturnType<typeof readWeeklyOutcomeNumbers>> | null>();
});

test('the last Berlin week matches the report total, releases and both rounded shares with their counts', () => {
  const weeks = [earlier, current];
  const html = render(weeks);
  expectReportLink(html);
  expect(weeks).toEqual([earlier, current]);
  const report = words(renderToStaticMarkup(<WeeklyNumbersView weeks={weeks} />));
  const summary = words(html);
  expect(summary).toContain('KW 53, 28.12.–01.01. bis jetzt');
  expect(summary).not.toContain('KW 52');
  const figures = [
    ['Überfällig am Ende der Woche', '21', ''],
    ['Übergaben freigegeben', '8', ''],
    ['Abgeschlossene Aufträge mit Arbeitsbericht', '67 %', '2 von 3'],
    ['Zeiten selbst gestempelt', '82 %', '9 von 11'],
  ] as const;
  for (const [label, value, counts] of figures) {
    expect(report).toContain(
      `${label === 'Überfällig am Ende der Woche' ? 'Zusammen' : label} ${value} ${counts}`.trim(),
    );
  }
  expect(summary.split('Wochenzahlen ').at(-1)).toBe(
    figures.map(([label, value, counts]) => `${value} ${label} ${counts}`.trim()).join(' '),
  );
});

test.each([[], [earlier, quiet]].map((weeks) => ({ weeks })))(
  'only a report without activity is empty',
  ({ weeks }) => {
    const html = render(weeks);
    expectReportLink(html);
    expect(html).toContain('Noch keine Wochenzahlen');
    expect(html).toContain('Sobald dein Team');
    expect(renderToStaticMarkup(<WeeklyNumbersView weeks={weeks} />)).toContain('Noch keine Wochenzahlen');
  },
);

test.each([
  { overdue: { ...earlier.overdue, blockerReviews: 1 } },
  { handover: current.handover },
  { workReports: { finished: 1, withReport: 0 } },
  { timeCapture: { entries: 1, byEmployee: 0 } },
])('earlier activity keeps a quiet running week visible with two zeros and two dashes', (activity) => {
  const html = render([{ ...earlier, ...activity }, quiet]);
  expectReportLink(html);
  expect(words(html)).toContain(
    '0 Überfällig am Ende der Woche 0 Übergaben freigegeben – Abgeschlossene Aufträge mit Arbeitsbericht – Zeiten selbst gestempelt',
  );
  expect(html).not.toContain(' von ');
});

test('loading keeps the report destination and reserves all four labels without showing zeros', () => {
  const html = renderToStaticMarkup(<WeeklyFigures result={null} />);
  expectReportLink(html);
  expect(html).toContain('aria-label="Wochenzahlen laden"');
  expect(html.match(/data-slot="skeleton"/g)).toHaveLength(8);
  expect(html).not.toContain('>0<');
  expect(html).not.toContain('Noch keine');
});

test.each(['load_failed', 'not_authenticated', 'no_active_org', 'not_authorized'])(
  '%s leaves the report link and a local retry, never empty figures or internal errors',
  (error) => {
    const html = renderToStaticMarkup(
      <WeeklyFigures result={{ success: false, error }} onRetry={() => undefined} />,
    );
    expectReportLink(html);
    expect(html).toContain('role="alert"');
    expect(html).toContain('Erneut versuchen');
    expect(html).not.toContain(error);
    expect(html).not.toContain('Noch keine');
    expect(html).not.toContain('Übergaben freigegeben');
  },
);
