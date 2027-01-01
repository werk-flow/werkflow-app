// Component contract: the period's Prüfhinweise group per kind and say who fixes each and where
// (werk-flow/werkflow-planning#48), for an Admin and for Büro; the close stays pressable (#88).
import { describe, expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { BannerProvider } from '@/components/ui/banner';
import type { TimePeriodDetail } from '@/lib/time-accounts/queries';

mock.module('@/lib/time-accounts/decision-actions', () => ({
  decidePeriodFinding: async () => ({ success: true }),
}));
mock.module('@/lib/time-accounts/actions', () => ({
  closeTimePeriod: async () => ({ success: true }),
}));
const RECORDED_ENTRY =
  'Mo., 07.09.2026 · 08:00–09:15 · Arbeit · <span class="whitespace-nowrap">1 Std. 15 Min.</span>';

const { TimePeriodFindings } = await import('@/components/zeiterfassung/time-period-findings');
const { TimePeriodCloseForm } = await import('@/components/zeiterfassung/time-period-close-form');

type Finding = TimePeriodDetail['findings'][number];

const PERIOD_ID = 'c0000000-0000-4000-8000-000000000001';
const PEOPLE = [
  { id: 'a0000000-0000-4000-8000-00000000000a', name: 'Jonas Kaltenbach' },
  { id: 'a0000000-0000-4000-8000-00000000000b', name: 'Daniel Krüger' },
  { id: 'a0000000-0000-4000-8000-00000000000c', name: 'Kevin Franke' },
];

function finding(
  index: number,
  kind: Finding['kind'],
  severity: string,
  explanation: Record<string, unknown> = {},
): Finding {
  const person = PEOPLE[index % PEOPLE.length];
  return {
    id: `f0000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    employeeRecordId: person?.id ?? null,
    employeeName: person?.name ?? null,
    kind,
    severity,
    explanation,
    decision: null,
    canApprove: true,
  };
}

// Three people without an account and without a policy, one without a
// Wochenplan, and one „Zeit ohne Zuordnung“ with its entries.
const FINDINGS: Finding[] = [
  finding(0, 'missing_opening_balance', 'close_blocked'),
  finding(1, 'missing_opening_balance', 'close_blocked'),
  finding(2, 'missing_opening_balance', 'close_blocked'),
  finding(3, 'missing_policy', 'close_blocked'),
  finding(4, 'missing_policy', 'close_blocked'),
  finding(5, 'missing_policy', 'close_blocked'),
  finding(6, 'unallocated_time', 'approval_required', {
    count: 1,
    minutes: 75,
    entries: [
      {
        date: '2026-09-07',
        startedAt: '2026-09-07T06:00:00.000Z',
        endedAt: '2026-09-07T07:15:00.000Z',
        activityKind: 'work',
        minutes: 75,
      },
    ],
  }),
  finding(8, 'missing_schedule', 'close_blocked'),
];

function render(viewer: { isAdmin: boolean; isOffice: boolean }): string {
  return renderToStaticMarkup(
    <BannerProvider>
      <TimePeriodFindings
        periodId={PERIOD_ID}
        findings={FINDINGS}
        liveSessions={[]}
        monthDifferences={[]}
        viewer={viewer}
      />
    </BannerProvider>,
  );
}

/** The markup of one kind's card, found by its accessible name. */
function card(markup: string, label: string): string {
  const start = markup.indexOf(`<article aria-label="${label}"`);
  expect(start, `no card for ${label}`).toBeGreaterThanOrEqual(0);
  return markup.slice(start, markup.indexOf('</article>', start));
}

describe('period findings', () => {
  test('one card per kind with every affected person, not one row per finding', () => {
    const markup = render({ isAdmin: true, isOffice: true });
    expect(markup.match(/<article /g)).toHaveLength(4);
    const accounts = card(markup, 'Zeitkonto fehlt');
    expect(accounts).toContain('3 Personen');
    for (const person of PEOPLE) expect(accounts).toContain(person.name);
    // Blocking kinds come first, in the label order.
    expect(markup.indexOf('aria-label="Arbeitszeitregel fehlt"')).toBeLessThan(
      markup.indexOf('aria-label="Zeitkonto fehlt"'),
    );
    expect(markup.indexOf('aria-label="Arbeitsplan fehlt"')).toBeLessThan(
      markup.indexOf('aria-label="Zeit ohne Zuordnung"'),
    );
  });

  test('as Admin, each setup gap links to its fixing screen', () => {
    const markup = render({ isAdmin: true, isOffice: true });
    for (const label of ['Zeitkonto fehlt', 'Arbeitszeitregel fehlt']) {
      const group = card(markup, label);
      expect(group).toContain('href="/zeiterfassung/einstellungen"');
      expect(group).not.toContain('Nur Admin');
    }
    expect(card(markup, 'Arbeitsplan fehlt')).toContain(`href="/mitarbeiter/${PEOPLE[2]?.id}"`);
    // The accessible name keeps the visible text as one phrase, so a spoken „Arbeitszeitmodell öffnen“ finds it (WCAG 2.5.3).
    expect(card(markup, 'Arbeitsplan fehlt')).toContain(
      `aria-label="Arbeitszeitmodell öffnen: ${PEOPLE[2]?.name}"`,
    );
  });

  test('as Büro, Admin-only gaps say „Nur Admin“ without a link, the Wochenplan stays linked', () => {
    const markup = render({ isAdmin: false, isOffice: true });
    for (const label of ['Zeitkonto fehlt', 'Arbeitszeitregel fehlt']) {
      const group = card(markup, label);
      expect(group).toContain('Nur Admin');
      expect(group).not.toContain('href=');
    }
    const schedule = card(markup, 'Arbeitsplan fehlt');
    expect(schedule).not.toContain('Nur Admin');
    expect(schedule).toContain(`href="/mitarbeiter/${PEOPLE[2]?.id}"`);
  });

  test('a time-approval holder without an office role is pointed to Admin and Büro for the Wochenplan', () => {
    const schedule = card(render({ isAdmin: false, isOffice: false }), 'Arbeitsplan fehlt');
    expect(schedule).toContain('Nur Admin und Büro');
    expect(schedule).not.toContain('href=');
  });

  test('running sessions join one card with the stored finding of their kind', () => {
    const markup = renderToStaticMarkup(
      <BannerProvider>
        <TimePeriodFindings
          periodId={PERIOD_ID}
          findings={[finding(0, 'open_session', 'close_blocked', { startedAt: '2026-09-30T05:00:00.000Z' })]}
          liveSessions={[1, 2].map((index) => ({
            employeeRecordId: PEOPLE[index]?.id ?? '',
            employeeName: PEOPLE[index]?.name ?? '',
            startedAt: '2026-09-30T06:00:00.000Z',
            status: 'open' as const,
          }))}
          monthDifferences={undefined}
          viewer={{ isAdmin: true, isOffice: true }}
        />
      </BannerProvider>,
    );
    expect(markup.match(/<article /g)).toHaveLength(1);
    const sessions = card(markup, 'Laufende Zeiterfassung');
    expect(sessions).toContain('3 Personen');
    for (const person of PEOPLE) expect(sessions).toContain(person.name);
    expect(sessions).toContain('seit 30.09.26, 08:00 · muss vor dem Abschluss beendet werden');
  });

  test('time that waits for approval names the person and the days and links to the approvals', () => {
    const markup = renderToStaticMarkup(
      <BannerProvider>
        <TimePeriodFindings
          periodId={PERIOD_ID}
          findings={[finding(0, 'pending_time', 'close_blocked', { dates: ['2026-09-07', '2026-09-08'] })]}
          liveSessions={[]}
          monthDifferences={undefined}
          viewer={{ isAdmin: false, isOffice: true }}
        />
      </BannerProvider>,
    );
    const waiting = card(markup, 'Nachgetragene Zeit wartet auf Freigabe');
    expect(waiting).toContain(PEOPLE[0]?.name ?? 'missing');
    expect(waiting).toContain('07.09.2026, 08.09.2026');
    expect(waiting).toContain('href="/zeiterfassung?tab=approvals"');
  });

  test('„Zeit ohne Zuordnung“ names the day, the minutes and the entry, and labels its reason field', () => {
    const unallocated = card(render({ isAdmin: true, isOffice: true }), 'Zeit ohne Zuordnung');
    expect(unallocated.replaceAll(/<[^>]+>/g, '')).toContain('Zeit ohne Zuordnung · 1 Person');
    expect(unallocated).toContain(RECORDED_ENTRY);
    const reasonId = `period-finding-reason-${FINDINGS[6]?.id}`;
    expect(unallocated).toMatch(new RegExp(`<label[^>]*for="${reasonId}"[^>]*>.*Begründung`));
    expect(unallocated).toContain(`id="${reasonId}"`);
  });
});

describe('recorded time that only Admin and Büro correct in the history', () => {
  const kindCard = (kind: Finding['kind'], label: string, isOffice: boolean) =>
    card(
      renderToStaticMarkup(
        <BannerProvider>
          <TimePeriodFindings
            periodId={PERIOD_ID}
            findings={[finding(0, kind, 'close_blocked')]}
            liveSessions={[]}
            monthDifferences={undefined}
            viewer={{ isAdmin: false, isOffice }}
          />
        </BannerProvider>,
      ),
      label,
    );

  test.each([
    ['missing_clock', 'Fehlende Buchung'],
    ['overlap', 'Überlappende Zeiten'],
  ] as const)(
    '%s links Büro to the history and tells an approver without an office role who fixes it',
    (kind, label) => {
      const office = kindCard(kind, label, true);
      expect(office).toContain('href="/zeiterfassung?tab=history"');
      expect(office).not.toContain('Nur Admin und Büro');
      const approver = kindCard(kind, label, false);
      expect(approver).toContain('Nur Admin und Büro');
      expect(approver).not.toContain('href=');
    },
  );
});

describe('changes a closed month misses', () => {
  const TITLE = 'Angaben weichen vom Abschluss ab';
  const DIFFERENCES: NonNullable<TimePeriodDetail['monthDifferences']> = [1, 0].map((index) => ({
    employeeRecordId: PEOPLE[index]?.id ?? '',
    employeeName: PEOPLE[index]?.name ?? '',
    causes: [
      {
        cause: 'absence',
        ranges: [
          { start: '2026-09-10', end: '2026-09-10' },
          { start: '2026-09-14', end: '2026-09-15' },
        ],
      },
      { cause: 'schedule', ranges: [{ start: '2026-09-01', end: '2026-09-30' }] },
      { cause: 'employment', ranges: [{ start: '2026-09-28', end: '2026-09-30' }] },
    ],
  }));
  const closed = (
    monthDifferences: TimePeriodDetail['monthDifferences'],
    isAdmin: boolean,
    findings: Finding[] = [],
  ) =>
    renderToStaticMarkup(
      <BannerProvider>
        <TimePeriodFindings
          periodId={PERIOD_ID}
          findings={findings}
          liveSessions={[]}
          monthDifferences={monthDifferences}
          viewer={{ isAdmin, isOffice: true }}
        />
      </BannerProvider>,
    );

  test('one card names each person with what changed on which days, before the other findings', () => {
    const markup = closed(DIFFERENCES, true, FINDINGS);
    const absences = card(markup, TITLE);
    expect(absences).toContain('2 Personen');
    for (const { employeeName } of DIFFERENCES) expect(absences).toContain(employeeName);
    const text = absences.replaceAll(/<[^>]+>/g, '');
    expect(text).toContain('Abwesenheit: 10.09.2026, 14.09.2026 – 15.09.2026');
    expect(text).toContain('Wochenplan: 01.09.2026 – 30.09.2026');
    expect(text).toContain('Ein- oder Austritt: 28.09.2026 – 30.09.2026');
    // A line breaks between two spans, never inside one.
    expect(absences).toContain('</span>, <span class="whitespace-nowrap">14.09.2026 – 15.09.2026</span>');
    expect(markup.indexOf(`aria-label="${TITLE}"`)).toBeLessThan(
      markup.indexOf('aria-label="Arbeitszeitregel fehlt"'),
    );
    expect(closed(DIFFERENCES, true)).not.toContain('Keine Prüfhinweise');
  });

  test('an Admin reads how to reopen the month, Büro whom to ask', () => {
    const admin = card(closed(DIFFERENCES, true), TITLE);
    const office = card(closed(DIFFERENCES, false), TITLE);
    expect(admin).toContain('Öffne dann diesen Monat wieder und bereite ihn für den Abschluss neu vor.');
    expect(admin).not.toContain('Bitte einen Admin');
    expect(office).toContain('Bitte einen Admin, den Monat wieder zu öffnen.');
    expect(office).not.toContain('Öffne dann diesen Monat wieder');
    // Closing takes the time approval, which neither role has by itself.
    for (const text of [admin, office]) expect(text).not.toContain('schließe');
  });

  test('without a difference, or for a viewer who is not told, there is no card', () => {
    for (const differences of [[], undefined]) {
      const markup = closed(differences, false);
      expect(markup).not.toContain(TITLE);
      expect(markup).toContain('Keine Prüfhinweise.');
    }
  });
});

describe('people outside the period by their entry and exit date', () => {
  const recorded = {
    count: 1,
    minutes: 75,
    entries: [
      {
        date: '2026-09-07',
        startedAt: '2026-09-07T06:00:00.000Z',
        endedAt: '2026-09-07T07:15:00.000Z',
        activityKind: 'work',
        minutes: 75,
      },
    ],
  };
  const cards = (viewer: { isAdmin: boolean; isOffice: boolean }) => {
    const markup = renderToStaticMarkup(
      <BannerProvider>
        <TimePeriodFindings
          periodId={PERIOD_ID}
          findings={[
            finding(0, 'time_outside_employment', 'close_blocked', recorded),
            finding(1, 'left_since_close', 'approval_required'),
          ]}
          liveSessions={[]}
          monthDifferences={undefined}
          viewer={viewer}
        />
      </BannerProvider>,
    );
    return {
      time: card(markup, 'Zeit außerhalb der Beschäftigung'),
      left: card(markup, 'Nicht mehr in diesem Monat'),
    };
  };

  test('the recorded time shows its day and hours, and Büro reaches the personnel record from both', () => {
    const { time, left } = cards({ isAdmin: false, isOffice: true });
    expect(time).toContain(RECORDED_ENTRY);
    expect(time).toContain(`href="/mitarbeiter/${PEOPLE[0]?.id}"`);
    expect(left).toContain(`href="/mitarbeiter/${PEOPLE[1]?.id}"`);
    expect(left).toContain(`aria-label="Personalakte öffnen: ${PEOPLE[1]?.name}"`);
    expect(left).toContain('Begründung');
    expect(time).not.toContain('Begründung');
  });

  test('an approver without an office role decides without a link to the personnel record', () => {
    const { time, left } = cards({ isAdmin: false, isOffice: false });
    expect(time).toContain('Mo., 07.09.2026 · 08:00–09:15');
    expect(left).toContain('Begründung');
    for (const group of [time, left]) expect(group).not.toContain('href=');
    // Only Admin and Büro change the dates or another person's time; the approver decides who leaves.
    expect(time).toContain('Nur Admin und Büro');
    expect(left).not.toContain('Nur Admin und Büro');
  });
});

describe('period close', () => {
  test('„Monat abschließen“ stays enabled while blockers remain and names them beside it', () => {
    const blocker = '3 blockierende Hinweise müssen zuerst behoben werden.';
    const markup = renderToStaticMarkup(
      <BannerProvider>
        <TimePeriodCloseForm periodId={PERIOD_ID} blockers={[blocker]} />
      </BannerProvider>,
    );
    const button = markup.slice(markup.indexOf('<button'), markup.indexOf('</button>'));
    expect(button).toContain('Monat abschließen');
    expect(button).not.toMatch(/\sdisabled(=|\s|>|$)/);
    expect(markup).toContain(blocker);
  });
});
