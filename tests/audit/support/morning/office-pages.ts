import { expect, type Browser, type Page, type Request, type Response } from '@playwright/test';

import { shapeOf } from '../../../../lib/testing/load/replay-plan';
import { officeView, type OfficeView } from '../../../../lib/testing/load/own-answer';
import { requireEnv } from '../../../golden/support/env';
import { openPage } from '../../../golden/support/streamed-content';
import { settleLiveShell } from '../performance-steps';
import type { CookieJar } from './people';

// The office's open start pages while the field clocks in. Admin and Büro see everybody's time, so
// each clock-in makes these pages read again: the calendar (components/kalender/use-calendar-range-data.ts),
// the clock state (components/clock-state-provider.tsx) and the active jobs (hooks/use-active-jobs.ts).
// They are real pages, so the app itself bundles the changes: 150 ms after the last one, at most one
// second after the first (lib/realtime/events.ts), and one read at a time (lib/realtime/live-reads.ts).

const STATIC_TYPES = new Set(['script', 'stylesheet', 'font', 'image', 'media', 'manifest']);
const QUIET_MS = 2_000;

export type OfficeRead = {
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

export type OfficePages = {
  count: number;
  /** Forgets every earlier read; the next ones count from now. */
  begin: () => void;
  /** Waits until no page reads any more, then returns the reads since `begin`. */
  finish: () => Promise<OfficeRead[]>;
  /** What the newest calendar each page read shows of these people and jobs; null before its first read. */
  shown: (users: readonly string[], jobs: readonly string[]) => Promise<(OfficeView | null)[]>;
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
  const calendars = new Map<number, Response>();
  let startedAt = Date.now();
  let lastActivity = startedAt;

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
      if (new URL(response.url()).pathname === '/api/calendar-window') calendars.set(index, response);
    });
    const ended = (request: Request): void => {
      const read = reads.get(request);
      if (!read) return;
      lastActivity = Date.now();
      read.endedAt = lastActivity;
      read.error = request.failure()?.errorText ?? null;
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
      startedAt = Date.now();
      lastActivity = startedAt;
    },
    finish: async () => {
      await expect
        .poll(
          () =>
            [...reads.values()].every((read) => read.endedAt !== null) &&
            Date.now() - lastActivity >= QUIET_MS,
          // eslint-disable-next-line playwright-spec/bounded-timeout -- how long the office's reads take is a result of the measurement
          { message: 'The office pages never went quiet', timeout: 60_000 },
        )
        .toBe(true);
      return [...reads.values()].map((read) => {
        const replaced = read.error?.includes('ERR_ABORTED') ?? false;
        return {
          page: read.page,
          shape: read.shape,
          atMs: read.startedAt - startedAt,
          ms: (read.endedAt ?? read.startedAt) - read.startedAt,
          status: read.status,
          replaced,
          failure: replaced
            ? null
            : (read.error ?? ((read.status ?? 0) >= 400 ? `status ${read.status}` : null)),
        };
      });
    },
    shown: async (users, jobs) =>
      Promise.all(
        pages.map(async (_, index) => {
          const calendar = calendars.get(index);
          return calendar ? officeView(await calendar.text(), users, jobs) : null;
        }),
      ),
    close: async () => {
      for (const page of pages) await page.context().close();
    },
  };
}
