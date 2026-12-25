import { expect, test } from 'bun:test';
import { useContext } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { JobDate, NextVisitsContext } from '@/components/auftraege/list/job-date';
import { ClientRequestsSection } from '@/components/kunden/client-requests-section';
import type { NextJobVisit } from '@/lib/jobs/next-visits';
import type { OpenClientRequest } from '@/lib/requests/open-client-requests';

const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

test('a work row names the next visit, else the planned date', () => {
  const visits: Record<string, NextJobVisit> = {
    timed: {
      date: '2026-12-10',
      endDate: '2026-12-10',
      startAt: '2026-12-10T06:30:00.000Z',
      endAt: '2026-12-10T14:15:00.000Z',
    },
    'all-day': { date: '2026-12-10', endDate: '2026-12-10', startAt: null, endAt: null },
    'timed-span': {
      date: '2026-12-07',
      endDate: '2026-12-10',
      startAt: '2026-12-07T07:00:00.000Z',
      endAt: '2026-12-10T15:00:00.000Z',
    },
    'all-day-span': { date: '2026-12-07', endDate: '2026-12-10', startAt: null, endAt: null },
  };
  const date = (id: string, plannedDate: string | null = '2026-11-02') =>
    text(
      renderToStaticMarkup(
        <NextVisitsContext value={visits}>
          <JobDate job={{ id, plannedDate }} empty="—" />
        </NextVisitsContext>,
      ),
    );
  expect(date('timed')).toBe('Nächster Einsatz Do., 10.12. 07:30–15:15');
  expect(date('all-day')).toBe('Nächster Einsatz Do., 10.12.');
  expect(date('timed-span')).toBe('Nächster Einsatz 07.12., 08:00 – 10.12., 16:00');
  expect(date('all-day-span')).toBe('Nächster Einsatz Mo., 07.12. – Do., 10.12.');
  expect(date('none')).toBe('02.11.2026');
  expect(date('none', null)).toBe('—');
});

test('a page that reads no visits, such as the employee page, gives its lists none', () => {
  const seen: unknown[] = [];
  function ListWithoutVisits() {
    seen.push(useContext(NextVisitsContext));
    return <JobDate job={{ id: 'job', plannedDate: '2026-11-02' }} />;
  }
  expect(text(renderToStaticMarkup(<ListWithoutVisits />))).toBe('02.11.2026');
  // An empty set would count as known visits, and the date filter would match projects through their jobs.
  expect(seen).toEqual([undefined]);
});

test('open Anfragen name the late callback before their state, and the section hides without any', () => {
  const request: OpenClientRequest = {
    id: 'request-1',
    requestNumber: 'AN-0001',
    summary: 'Heizung fällt aus',
    status: 'in_klaerung',
    receivedAt: '2026-12-09T08:00:00.000Z',
    callbackDueAt: '2026-12-10T09:00:00.000Z',
    callbackOverdue: false,
  };
  const section = (requests: OpenClientRequest[]) =>
    renderToStaticMarkup(<ClientRequestsSection requests={requests} />);
  expect(section([])).toBe('');
  const open = section([request]);
  expect(open).toContain('href="/anfragen/request-1"');
  expect(text(open)).toBe(
    'Offene Anfragen 1 09.12.2026 Heizung fällt aus Rückruf bis 10.12.2026, 10:00 · AN-0001 In Klärung',
  );
  expect(text(section([{ ...request, callbackOverdue: true }]))).toEndWith('Rückruf überfällig');
  expect(text(section([{ ...request, callbackDueAt: null }]))).toEndWith(
    'Heizung fällt aus AN-0001 In Klärung',
  );
});
