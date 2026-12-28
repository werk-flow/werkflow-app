// Component contract: an employee's own Zeitkonto shows a month the preparation
// could not calculate for them as „—“ with its cause, never 0:00, while a
// calculated month of zero still reads 0:00 (werk-flow/werkflow-planning#264).
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { TimeAccountOverviewContent } from '@/components/zeiterfassung/time-account-overview-lists';

const ZERO = { targetMinutes: 0, creditedMinutes: 0, periodDeltaMinutes: 0, closingBalanceMinutes: 0 };

type Overview = Parameters<typeof TimeAccountOverviewContent>[0]['overview'];
const EMPTY: Overview = {
  employeeRecordId: null,
  account: null,
  periods: [],
  events: [],
  hasMorePeriods: false,
  hasMoreEvents: false,
};

function render(outcome: Overview['periods'][number]['outcome']): string {
  return renderToStaticMarkup(
    <TimeAccountOverviewContent
      isAdmin={false}
      overview={{
        ...EMPTY,
        periods: [{ id: 'p1', startDate: '2026-11-01', endDate: '2026-11-30', state: 'prepared', outcome }],
      }}
    />,
  );
}

test('only an admin gets the link to open an account', () => {
  const admin = renderToStaticMarkup(<TimeAccountOverviewContent overview={EMPTY} isAdmin />);
  const staff = renderToStaticMarkup(<TimeAccountOverviewContent overview={EMPTY} isAdmin={false} />);
  expect(admin).toContain('href="/zeiterfassung/einstellungen"');
  expect(staff).not.toContain('href=');
  expect(staff).toContain('„Regeln &amp; Export“');
});

test('the account distinguishes adjustments and shows a closing month without exposing its stored date', () => {
  const events = ['manual_adjustment', 'payout', 'expiry', 'period_close'].map((kind, index) => ({
    id: kind,
    kind,
    minutes: -90,
    effectiveDate: '2026-11-30',
    reason: index === 3 ? 'Periodenabschluss 2026-11-01' : 'Grund',
  }));
  const html = renderToStaticMarkup(
    <TimeAccountOverviewContent
      isAdmin={false}
      overview={{ ...EMPTY, account: { id: 'a', openedOn: '2026-11-01', currentBalanceMinutes: 10 }, events }}
    />,
  );
  for (const label of ['Korrektur', 'Auszahlung', 'Verfall']) expect(html).toContain(label + ' · 30.11.2026');
  expect(html).toContain('Periodenabschluss November 2026');
  expect(html).not.toContain('2026-11-01');
});

test('an uncalculated month shows „—“ and its cause in the table and on the phone card', () => {
  const html = render({ computed: false, causes: ['missing_opening_balance'] });
  // Three values each in the phone card and the table row.
  expect(html.match(/>—</g)).toHaveLength(6);
  expect(html.match(/nicht berechnet</g)).toHaveLength(6);
  expect(html.match(/Nicht berechnet: Zeitkonto fehlt/g)).toHaveLength(2);
  expect(html).not.toContain('0:00');
});

test('a calculated month of zero shows 0:00', () => {
  const html = render({ computed: true, ...ZERO });
  expect(html.match(/0:00/g)).toHaveLength(6);
  expect(html).not.toContain('Nicht berechnet');
  expect(html).not.toContain('nicht berechnet');
  expect(html).not.toContain('—');
});
