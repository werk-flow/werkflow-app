import { describe, expect, test } from 'bun:test';
import { defaultJobListDirection, jobListHref, parseJobListQuery } from './list-page';

describe('server list selection', () => {
  test('the default includes every active status and keeps the archive independently closed', () => {
    expect(parseJobListQuery({}, 'active')).toMatchObject({
      page: 1,
      pageSize: 50,
      status: 'alle',
      entryType: 'alle',
      enabled: true,
    });
    expect(parseJobListQuery({}, 'archived').enabled).toBe(false);
    expect(parseJobListQuery({ archived_open: '1' }, 'archived').enabled).toBe(true);
  });
  test('section parameters do not bleed into another list and accept production UUIDs', () => {
    const params = {
      active_clients: 'b2000001-0000-0000-0000-000000000001,broken',
      active_q: '  Boiler  ',
      active_page: '2',
      archived_q: 'Finished',
      active_sort: 'title;delete',
      active_direction: 'sideways',
    };
    expect(parseJobListQuery(params, 'active')).toMatchObject({
      clientIds: ['b2000001-0000-0000-0000-000000000001'],
      search: 'Boiler',
      page: 2,
      sort: 'datum',
      direction: 'desc',
    });
    expect(parseJobListQuery(params, 'archived')).toMatchObject({
      clientIds: [],
      search: 'Finished',
      page: 1,
    });
  });
  test('a search cut at its limit ends without a space, so the list recognises it in its trimmed field', () => {
    const typed = `${'a'.repeat(249)} b`;
    for (const section of ['active', 'parked', 'archived'] as const)
      expect(parseJobListQuery({ [`${section}_q`]: typed }, section).search).toBe('a'.repeat(249));
  });
  test('only one exact „Ohne Termin“ of the active list counts, and it wins over date bounds', () => {
    const bounds = { active_from: '2026-03-01', active_to: '2026-03-31' };
    expect(parseJobListQuery({ ...bounds, active_undated: '1' }, 'active')).toMatchObject({
      undated: true,
      dateFrom: '',
      dateTo: '',
    });
    for (const value of ['0', 'true', '', ['1', '1'], undefined])
      expect(parseJobListQuery({ ...bounds, active_undated: value }, 'active')).toMatchObject({
        undated: false,
        dateFrom: '2026-03-01',
        dateTo: '2026-03-31',
      });
    for (const section of ['parked', 'archived'] as const)
      expect(parseJobListQuery({ [`${section}_undated`]: '1' }, section).undated).toBe(false);
  });
  test('an address of the list reads back as the choices it was built from', () => {
    const read = (href: string) => Object.fromEntries(new URL(href, 'https://app.example').searchParams);
    expect(jobListHref({ active: { undated: true } })).toBe('/auftraege?active_undated=1');
    const interrupted = read(jobListHref({ active: { status: 'interrupted' } }));
    expect(parseJobListQuery(interrupted, 'active')).toMatchObject({
      status: 'interrupted',
      entryType: 'alle',
      search: '',
      page: 1,
    });
    const calendar = jobListHref({ active: { undated: true, entryType: 'jobs' } });
    expect(calendar).toBe('/auftraege?active_undated=1&active_type=jobs');
    expect(parseJobListQuery(read(calendar), 'active')).toMatchObject({ undated: true, entryType: 'jobs' });
    const search = read(
      jobListHref({ active: { search: 'Müller & 1' }, archived: { search: 'x', open: true } }),
    );
    expect(parseJobListQuery(search, 'active').search).toBe('Müller & 1');
    expect(parseJobListQuery(search, 'archived')).toMatchObject({ search: 'x', enabled: true });
  });
  test('an address takes no choice that its section ignores', () => {
    const choice = { search: 'Bad', undated: true } as const;
    // @ts-expect-error Only the active list knows „Ohne Termin“, also when both sections share one object.
    jobListHref({ active: choice, parked: choice });
    // @ts-expect-error Only the archive starts closed.
    jobListHref({ active: { open: true } });
  });
  test('an employee opens the list earliest date first, the office newest first, and a chosen direction wins', () => {
    const employee = defaultJobListDirection(false);
    expect(parseJobListQuery({}, 'active', undefined, employee)).toMatchObject({
      sort: 'datum',
      direction: 'asc',
    });
    expect(parseJobListQuery({}, 'active', undefined, defaultJobListDirection(true)).direction).toBe('desc');
    expect(parseJobListQuery({ active_direction: 'desc' }, 'active', undefined, employee).direction).toBe(
      'desc',
    );
  });
  test('server selection resolves hidden sort columns before the page boundary in every section', () => {
    for (const section of ['active', 'parked', 'archived'] as const) {
      expect(parseJobListQuery({}, section, ['nr', 'bezeichnung'])).toMatchObject({
        sort: 'nr',
        direction: 'desc',
      });
      expect(
        parseJobListQuery({ [`${section}_sort`]: 'kunde', [`${section}_direction`]: 'asc' }, section, [
          'bezeichnung',
          'datum',
        ]),
      ).toMatchObject({ sort: 'bezeichnung', direction: 'asc' });
      expect(parseJobListQuery({ [`${section}_sort`]: 'datum' }, section, ['nr', 'datum']).sort).toBe(
        'datum',
      );
    }
  });
});
