import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { WeeklyFigures } from '@/components/dashboard/weekly-figures';
import { WeeklyFiguresFrame } from '@/components/dashboard/weekly-figures-frame';
import { WeeklyNumbersView } from '@/components/kennzahlen/weekly-numbers-view';
import type { WeeklyNumbers } from '@/lib/weekly-numbers/format';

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

const replace = () => Promise.resolve();

function render(weeks: WeeklyNumbers[]) {
  return renderToStaticMarkup(
    <WeeklyFigures read={{ data: weeks, isLoading: false, isStale: false, replace }} icon={null} />,
  );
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

test('while the figures load, their place names the report, link and all four labels of the loaded week', () => {
  const html = renderToStaticMarkup(<WeeklyFiguresFrame />);
  expect(
    renderToStaticMarkup(
      <WeeklyFigures read={{ data: undefined, isLoading: true, isStale: false, replace }} icon={null} />,
    ),
    'the first read keeps the place the page skeleton held',
  ).toBe(html);
  expectReportLink(html);
  expect(html).toContain('aria-label="Wochenzahlen laden"');
  expect(html.match(/data-slot="skeleton"/g)).toHaveLength(8);
  expect(html).not.toContain('>0<');
  expect(html).not.toContain('Noch keine');
  // A quiet week shows its labels without counts; what is left beside its values must be the placeholder's words.
  const labels = (markup: string) =>
    words(markup.replace(/>[0–]</g, '><'))
      .split('Wochenzahlen ')
      .at(-1);
  const loaded = render([{ ...earlier, handover: current.handover }, quiet]);
  expect(labels(html)).toBe(labels(loaded));
});

test('a failed first read leaves the report link and a local retry, never empty figures', () => {
  const html = renderToStaticMarkup(
    <WeeklyFigures read={{ data: undefined, isLoading: false, isStale: false, replace }} icon={null} />,
  );
  expectReportLink(html);
  expect(html).toContain('role="alert"');
  expect(html).toContain('Erneut versuchen');
  expect(html).not.toContain('Noch keine');
  expect(html).not.toContain('Übergaben freigegeben');
});
