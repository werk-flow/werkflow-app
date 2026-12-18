import { describe, expect, test } from 'bun:test';

import { CLOCK_READ_SHAPE, clockReadBytes, jsonRows, payloadShape, routePattern } from './lab-shapes';

const APP = 'http://localhost:3000';

describe('lab request shapes', () => {
  test('a pathname maps to its inventory route; ids and numbers never enter a shape', () => {
    expect(routePattern('/auftraege')).toBe('/auftraege');
    expect(routePattern('/auftraege/PERF-1a2b3c-2500')).toBe('/auftraege/[jobNumber]');
    expect(routePattern('/auftraege/projekt/P-1/J-2')).toBe('/auftraege/projekt/[projectNumber]/[jobNumber]');
    expect(routePattern('/kunden/0f1e2d3c-1111-2222-3333-444455556666')).toBe('/kunden/[clientId]');
    expect(routePattern('/api/unknown/42')).toBe('/api/unknown/[id]');
  });

  test('a request is named by its kind and route, a background read by its kind only', () => {
    const shape = (
      method: string,
      path: string,
      resourceType: string,
      headers: Record<string, string> = {},
    ) => payloadShape({ method, url: `${APP}${path}`, resourceType, headers, appOrigin: APP });
    expect(shape('GET', '/auftraege', 'document')).toBe('document:/auftraege');
    expect(shape('GET', '/auftraege/A-1?_rsc=x', 'fetch', { rsc: '1' })).toBe('route:/auftraege/[jobNumber]');
    expect(shape('GET', '/auftraege', 'fetch', { rsc: '1', 'next-router-prefetch': '1' })).toBe(
      'prefetch:/auftraege',
    );
    expect(shape('POST', '/dashboard', 'fetch', { 'next-action': 'abc' })).toBe('action:/dashboard');
    expect(shape('GET', '/api/background-read?kind=parked-jobs&input=%7B%7D', 'fetch')).toBe(
      'background:parked-jobs',
    );
    expect(shape('GET', '/api/calendar-window?from=2026-01-01', 'fetch')).toBe('api:/api/calendar-window');
    expect(shape('GET', '/_next/static/chunks/a.js', 'script')).toBe('script');
  });

  test("the browser's own Supabase calls are named by their path without ids", () => {
    expect(
      payloadShape({
        method: 'GET',
        url: 'http://172.20.0.1:54321/rest/v1/jobs/0f1e2d3c-1111-2222-3333-444455556666?select=*',
        resourceType: 'fetch',
        headers: {},
        appOrigin: APP,
      }),
    ).toBe('direct:/rest/v1/jobs/[id]');
  });

  test('the row count of a JSON read is its longest array within three levels', () => {
    expect(jsonRows({ success: true, data: { rows: [1, 2, 3], other: [1] } })).toBe(3);
    expect(jsonRows([1, 2])).toBe(2);
    expect(jsonRows({ success: true, state: { minutes: 3 } })).toBeNull();
    expect(jsonRows({ a: { b: { c: { d: [1, 2] } } } })).toBeNull();
  });

  // Two clock-out reads of one build, recorded by the field lab on 2026-12-18: they differ only in
  // the elapsed minutes, whose float digits follow how long the step took.
  const clockedOut = (minutes: string, fetchedAt: string): string =>
    `{"success":true,"state":{"todayMinutes":${minutes},"workMinutes":${minutes},"breakMinutes":0,` +
    `"timelineSegments":[{"type":"work","minutes":${minutes}}],"autoBreakThresholdMinutes":360,` +
    `"status":"clocked_out","isClockedIn":false,"fetchedAt":"${fetchedAt}"}}`;

  test('two clock reads that differ only in the digits of their elapsed minutes count the same bytes', () => {
    const slow = clockedOut('0.3093166666666667', '2026-12-18T15:20:41.512Z');
    const fast = clockedOut('0.239', '2026-12-18T15:32:02.196Z');
    expect(new TextEncoder().encode(slow).length).not.toBe(new TextEncoder().encode(fast).length);
    expect(clockReadBytes(slow)).toBe(clockReadBytes(fast));
    expect(clockReadBytes(clockedOut('12.5', '2026-12-18T15:32:02.196Z'))).toBe(
      clockReadBytes(clockedOut('12', '2026-12-18T15:32:02.196Z')),
    );
  });

  test('two clock reads whose timestamps differ only in the digits of their second fraction count the same bytes', () => {
    // Postgres drops a fraction's trailing zeros: two clock-ins recorded by the field lab on 2026-12-18.
    const clockedIn = (at: string): string =>
      `{"success":true,"state":{"status":"working","clockInTime":"${at}","statusStartedAt":"${at}",` +
      `"fetchedAt":"2026-12-18T15:31:46.387Z"}}`;
    const trimmed = clockedIn('2026-12-18T15:27:52.59535+00:00');
    const full = clockedIn('2026-12-18T15:31:46.093707+00:00');
    expect(new TextEncoder().encode(trimmed).length).not.toBe(new TextEncoder().encode(full).length);
    expect(clockReadBytes(trimmed)).toBe(clockReadBytes(full));
    expect(clockReadBytes(clockedIn('2026-12-18T15:27:52+00:00'))).toBe(clockReadBytes(full));
  });

  test('a clock read counts every other byte of its body', () => {
    const clockedIn = clockedOut('0.239', '2026-12-18T15:32:02.196Z').replace('clocked_out', 'clocked_in');
    expect(clockReadBytes(clockedOut('0.239', '2026-12-18T15:32:02.196Z')) - clockReadBytes(clockedIn)).toBe(
      1,
    );
    expect(clockReadBytes('{"note":"Überstunden"}')).toBe(23);
    // A text that only ends in a timestamp, such as a job title, keeps every byte.
    const titled = '{"activeJobInfo":{"title":"Prüfung 2026-12-18T15:27:52.595350Z"}}';
    expect(clockReadBytes(titled)).toBe(new TextEncoder().encode(titled).length);
    expect(CLOCK_READ_SHAPE).toBe(
      payloadShape({
        method: 'GET',
        url: `${APP}/api/time-tracking-state?kind=clock`,
        resourceType: 'fetch',
        headers: {},
      }),
    );
  });
});
