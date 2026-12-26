import { describe, expect, test } from 'bun:test';

import {
  CLOCK_READ_SHAPE,
  clockReadBytes,
  duplicateReads,
  jsonRows,
  payloadShape,
  routePattern,
  scriptNameBytes,
} from './lab-shapes';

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

  test('a read that brings the same answer to the same request again is a duplicate', () => {
    const window = { shape: 'api:/api/calendar-window', readDigest: 'a', joinCatchUp: false };
    const board = { shape: 'api:/api/calendar-board', readDigest: 'b', joinCatchUp: false };
    // The visit move's settlement read and the echo's read of lab.office.visit-move.
    expect(duplicateReads([window, board, window, board])).toEqual([
      'api:/api/calendar-board came 2 times with the same answer',
      'api:/api/calendar-window came 2 times with the same answer',
    ]);
    // A read whose answer or request changed brought something new.
    expect(duplicateReads([window, { ...window, readDigest: 'c' }, board])).toEqual([]);
    // One digest in two shapes is two reads.
    expect(duplicateReads([window, { ...board, readDigest: 'a' }])).toEqual([]);
  });

  test('only a join catch-up may repeat the answer of the read before it', () => {
    const counts = { shape: 'api:/api/attention-counts', readDigest: 'a', joinCatchUp: false };
    const joinCatchUp = { ...counts, joinCatchUp: true };
    // lab.field.cold-start: the mount read, then the catch-up when the database listener is ready.
    expect(duplicateReads([counts, joinCatchUp])).toEqual([]);
    // A repeat after the catch-up is a duplicate still; the catch-up's tag covers only itself.
    expect(duplicateReads([counts, joinCatchUp, counts])).toEqual([
      'api:/api/attention-counts came 2 times with the same answer',
    ]);
    expect(duplicateReads([joinCatchUp, counts])).toEqual([
      'api:/api/attention-counts came 2 times with the same answer',
    ]);
  });
});

// The forms a page answer of a production build names its script files in (CI run 51851883595).
describe('the script file names of an answer', () => {
  const size = (text: string): number => new TextEncoder().encode(text).length;
  const ELEMENT =
    '["$","script","script-0",{"src":"/_next/static/chunks/0jt9.js","async":true,"nonce":"$undefined"}]';
  const NAMES = '3:"/_next/static/chunks/2ez-uws2cn11o.js"\n8:"static/chunks/1m-bnw7kja-7t.js"\n';
  const answer = (names: string, first: string, second: string, element: string): string =>
    `0:{"a":"$@1","b":"x"}\n${names}18:I[332105,[${first}],"PressFeedback"]\n` +
    `19:I[339756,[${second}],"default",1]\n:HL["/_next/static/chunks/0a.css","style"]\n` +
    `1:[["$","p","$3",{"title":"Größe"}],[${element}]]\n`;
  const named = answer(NAMES, '"$3",["$4",["$8","$9"],[19911,14697]]', '"$3","$8"', ELEMENT);
  const bare = answer('', '', '', '');

  test('its name rows, the file lists of its components and its script elements are counted, nothing else', () => {
    expect(scriptNameBytes(named)).toBe(size(named) - size(bare));
    expect(scriptNameBytes(bare)).toBe(0);
  });

  test('a document also counts its script tags, and its payload as escaped and cut anywhere', () => {
    const piece = (text: string): string =>
      `<script>self.__next_f.push([1,${JSON.stringify(text)}])</script>`;
    const page = (tags: string, flight: string, cut: number): string =>
      `<!DOCTYPE html><html><head>${tags}</head><p>static/chunks/</p>` +
      `${piece(flight.slice(0, cut))}${piece(flight.slice(cut))}</html>`;
    const tags =
      '<link rel="preload" as="script" fetchPriority="low" href="/_next/static/chunks/2ez.js"/>' +
      '<script src="/_next/static/chunks/2ez.js" async=""></script>';
    for (const cut of [NAMES.length, named.indexOf('$8'), named.length])
      expect(scriptNameBytes(page(tags, named, cut))).toBe(
        size(page(tags, named, cut)) - size(page('', bare, 5)),
      );
  });

  test('an answer cut inside a file list or a name keeps every byte of the cut row and of the data around it', () => {
    const data = '20:{"title":"Heizung"}\n';
    for (const cut of ['21:I[7,["$3","$', '21:I[7,["$3","$8"]', '21:"static/chunks/1m-bn'])
      for (const text of [`${data}${cut}`, `${cut}\n${data}`, `${cut}${data}`])
        expect(scriptNameBytes(`${NAMES}${text}`)).toBe(size(NAMES));
  });

  test('a file list that holds anything else counts as sent', () => {
    expect(scriptNameBytes('21:I[7,["$3",{"title":"Heizung"}],"default"]\n')).toBe(0);
    expect(scriptNameBytes('static/chunks/a.js')).toBe(0);
  });
});
