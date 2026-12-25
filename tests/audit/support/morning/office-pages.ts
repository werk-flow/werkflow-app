import { expect, type Browser, type Page, type Request } from '@playwright/test';

import { shapeOf } from '../../../../lib/testing/load/replay-plan';
import { officeView, type OfficeView } from '../../../../lib/testing/load/own-answer';
import { requireEnv } from '../../../golden/support/env';
import { openPage } from '../../../golden/support/streamed-content';
import { settleLiveShell } from '../performance-steps';
import type { CookieJar } from './people';
import { reasonOf, sideValue } from './side-values';

// The office's open start pages while the field clocks in. Admin and Büro see everybody's time, so
// each clock-in makes these pages read again: the calendar (components/kalender/use-calendar-range-data.ts),
// the clock state (components/clock-state-provider.tsx) and the active jobs (hooks/use-active-jobs.ts).
// They are real pages, so the app itself bundles the changes: 150 ms after the last one, at most one
// second after the first (lib/realtime/events.ts), and one read at a time (lib/realtime/live-reads.ts).

const STATIC_TYPES = new Set(['script', 'stylesheet', 'font', 'image', 'media', 'manifest']);
const QUIET_MS = 2_000;
/** How long the pages may go on reading; a page that never rests is a finding. */
const REST_LIMIT_MS = 40_000;

type OfficeRead = {
  page: number;
  shape: string;
  /** From the start of the pattern. */
  atMs: number;
  ms: number;
  status: number | null;
  /** The app drops a read that a newer one replaces; that is no failure. */
  replaced: boolean;
  failure: string | null;
};

type Open = {
  page: number;
  shape: string;
  startedAt: number;
  endedAt: number | null;
  error: string | null;
  status: number | null;
};

/** The reads since `begin`, and whether the pages came to rest within the limit. */
export type OfficeReads = { reads: OfficeRead[]; quiet: boolean };

/** What the newest calendar whose text could be read shows, and why a newer one could not be read. */
export type Shown = { view: OfficeView | null; lost: string | null };

type Ordered = { order: number; value: string };
type Calendar = { text: Ordered | null; lost: Ordered | null };

export type OfficePages = {
  count: number;
  /** Forgets every earlier read; the next ones count from now. */
  begin: () => void;
  /** Waits until no page reads any more, at most `limitMs`, then returns the reads since `begin`. */
  finish: (limitMs?: number) => Promise<OfficeReads>;
  /** What each page's calendar shows of these people and jobs. */
  shown: (users: readonly string[], jobs: readonly string[]) => Promise<Shown[]>;
  close: () => Promise<void>;
};

export async function openOfficePages(input: {
  browser: Browser;
  origins: readonly string[];
  jars: readonly CookieJar[];
}): Promise<OfficePages> {
  const { browser, origins, jars } = input;
  const gateway = new URL(requireEnv('NEXT_PUBLIC_SUPABASE_URL')).origin;
  const reads = new Map<Request, Open>();
  const calendars = new Map<number, Calendar>();
  let texts: Promise<void>[] = [];
  let startedAt = Date.now();
  let lastActivity = startedAt;

  /** Read as soon as it ends: the browser keeps no text of a read the page drops, and not every old one. */
  const keepCalendar = async (request: Request, index: number, order: number): Promise<void> => {
    let text: string | undefined;
    let lost = request.failure()?.errorText ?? 'no answer';
    try {
      text = await (await request.response())?.text();
    } catch (error) {
      // -- fails open on purpose: the reason stands in the report in the calendar's place
      lost = request.failure()?.errorText ?? reasonOf(error);
    }
    if (!reads.has(request)) return;
    const newest = calendars.get(index) ?? { text: null, lost: null };
    if (text === undefined) {
      if (order >= (newest.lost?.order ?? 0)) newest.lost = { order, value: lost };
    } else if (order >= (newest.text?.order ?? 0)) newest.text = { order, value: text };
    calendars.set(index, newest);
  };

  const follow = (page: Page, index: number, origin: string): void => {
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (![origin, gateway].includes(url.origin) || STATIC_TYPES.has(request.resourceType())) return;
      if (url.pathname.startsWith('/_next/static/')) return;
      lastActivity = Date.now();
      reads.set(request, {
        page: index,
        shape: shapeOf(request.method(), `${url.pathname}${url.search}`),
        startedAt: lastActivity,
        endedAt: null,
        error: null,
        status: null,
      });
    });
    page.on('response', (response) => {
      const read = reads.get(response.request());
      if (!read) return;
      read.status = response.status();
    });
    const ended = (request: Request): void => {
      const read = reads.get(request);
      if (!read) return;
      lastActivity = Date.now();
      read.endedAt = lastActivity;
      read.error = request.failure()?.errorText ?? null;
      if (new URL(request.url()).pathname === '/api/calendar-window')
        texts.push(keepCalendar(request, index, read.startedAt));
    };
    page.on('requestfinished', ended);
    page.on('requestfailed', ended);
  };

  const pages: Page[] = [];
  for (const [index, jar] of jars.entries()) {
    const origin = origins[index % origins.length];
    if (!origin) throw new Error('The office pages need an app process.');
    const context = await browser.newContext({
      baseURL: origin,
      viewport: { width: 1440, height: 900 },
      locale: 'de-DE',
      timezoneId: 'Europe/Berlin',
      serviceWorkers: 'block',
    });
    await context.addCookies([...jar].map(([name, value]) => ({ name, value, url: origin })));
    const page = await openPage(context);
    follow(page, index, origin);
    await page.goto('/dashboard');
    await settleLiveShell(page);
    pages.push(page);
  }

  return {
    count: pages.length,
    begin: () => {
      reads.clear();
      calendars.clear();
      texts = [];
      startedAt = Date.now();
      lastActivity = startedAt;
    },
    finish: async (limitMs = REST_LIMIT_MS) => {
      const resting = (): boolean =>
        [...reads.values()].every((read) => read.endedAt !== null) && Date.now() - lastActivity >= QUIET_MS;
      const rest = await sideValue(
        // eslint-disable-next-line playwright-spec/bounded-timeout -- how long the office's reads take is a result of the measurement
        () => expect.poll(resting, { timeout: limitMs, intervals: [50] }).toBe(true),
        limitMs + 2_000,
      );
      const quiet = 'value' in rest;
      const now = Date.now();
      return {
        quiet,
        reads: [...reads.values()].map((read) => {
          const replaced = read.error?.includes('ERR_ABORTED') ?? false;
          const refused = (read.status ?? 0) >= 400 ? `status ${read.status}` : null;
          return {
            page: read.page,
            shape: read.shape,
            atMs: read.startedAt - startedAt,
            ms: (read.endedAt ?? now) - read.startedAt,
            status: read.status,
            replaced,
            failure: replaced ? null : (read.error ?? (read.endedAt === null ? 'still open' : refused)),
          };
        }),
      };
    },
    shown: async (users, jobs) => {
      await Promise.all(texts);
      return pages.map((_, index) => {
        const { text = null, lost = null } = calendars.get(index) ?? {};
        return {
          view: text ? officeView(text.value, users, jobs) : null,
          lost: lost && lost.order > (text?.order ?? 0) ? lost.value : null,
        };
      });
    },
    close: async () => {
      for (const page of pages) await page.context().close();
    },
  };
}
