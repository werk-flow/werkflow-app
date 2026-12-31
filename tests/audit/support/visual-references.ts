import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

import { expect, test, type Locator, type Page, type PageScreenshotOptions } from '@playwright/test';
import { addLocalDays } from '@werkflow/domain/berlin';
import { WEEKDAY_SHORT } from '../../../lib/calendar/board-layout';
import {
  MAX_DIFFERING_SHARE,
  MAX_WINDOW_PIXELS,
  WINDOW,
  densestWindow,
} from '../../../lib/testing/visual-local-change';
import { formatBerlin } from '../../../lib/utils';
import { weekLabel } from '../../../lib/weekly-numbers/format';
import { hydrated, settled } from '../../golden/support/steps/interaction';
import { clockInLauncher } from '../../golden/support/steps/time-clock';
import { showAppFonts } from './app-fonts';
import {
  SHELL,
  expectEntryLook,
  navigationEntries,
  otherSide,
  withCurrentEntryAtRest,
  withOtherLifted,
  type Region,
} from './shell-regions';

// Capture rules for the visual reference group (docs/technical/standards-audit.md,
// "Rendered design acceptance"). A reference is a viewport screenshot of a
// settled page: every live read landed, no skeleton, drawn in the app's fonts, the clock launcher ready, and every
// text the app derives from the wall clock, a record number's year included, replaced by a constant stand-in.
// Replacing text keeps the layout of the stand-in constant, where a mask would
// still let a longer weekday or month name move its neighbours. The week chart's
// mark on today's weekday moves to Monday, the day every stand-in names. The calendar
// shows a week owned relative to the run day, so its range, week number and
// day numbers get stand-ins too; that week never holds today, so no now line
// or today mark is drawn.

declare global {
  interface Window {
    /** The stand-in observer of the current page, replaced when a capture installs a new one. */
    __visualReferenceObserver?: MutationObserver;
  }
}

export const DESKTOP = { width: 1440, height: 900 } as const;
export const PHONE = { width: 375, height: 812 } as const;

const MONTHS = 'Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember';
const SHORT_MONTHS = 'Jan|Feb|Mär|Apr|Mai|Jun|Jul|Aug|Sep|Sept|Okt|Nov|Dez';
const WEEKDAYS = 'Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag';
const UNITS = 'Sekunden?|Minuten?|Stunden?|Tagen?|Tag|Wochen?|Monaten?|Monat|Jahren?|Jahr';

// One ordinary Monday and its week, including the board headings and the separate date-picker segments.
const MONDAY = '2026-01-12';
const SUNDAY = addLocalDays(MONDAY, 6);
const WEEK = weekLabel({ weekStart: MONDAY, lastDay: SUNDAY });
const DATE = formatBerlin(MONDAY, 'date');
const LONG_DATE = formatBerlin(MONDAY, 'longDate');
const SHORT_MONTH = formatBerlin(MONDAY, 'shortMonthYear');
const SHORT_MONTH_DATE = `${DATE.slice(0, 2)}. ${SHORT_MONTH}`;
export const DATE_SEGMENTS: Readonly<Record<string, string>> = {
  day: MONDAY.slice(8),
  month: MONDAY.slice(5, 7),
  year: MONDAY.slice(0, 4),
};
export const BOARD_DATES: Readonly<Record<string, string>> = Object.fromEntries(
  WEEKDAY_SHORT.map((weekday, index) => {
    const date = formatBerlin(addLocalDays(MONDAY, index), 'date');
    return [weekday, date.slice(0, 6)] as const;
  }),
);

/** The week's target of an ordinary week. */
const WEEK_TARGET = 'Soll: 40 Std.';

/** Clock-derived text and its constant stand-in, applied in this order. */
const CLOCK_TEXT: readonly (readonly [string, string])[] = [
  [`Guten (Morgen|Tag|Abend)`, 'Guten Tag'],
  // A record number the database issues carries the year it was created (`SRV-2027-001`).
  ['\\b([A-Z]{1,4})-\\d{4}-(\\d{3,})\\b', '$1-2026-$2'],
  [`\\b\\d{1,2}\\.\\s?(${MONTHS})\\s\\d{4}`, LONG_DATE],
  [`\\b\\d{1,2}\\.\\s?(${SHORT_MONTHS})\\.?\\s\\d{4}`, SHORT_MONTH_DATE],
  [`\\b\\d{1,2}\\.\\s?(${MONTHS})\\b`, LONG_DATE.slice(0, -5)],
  [`\\b\\d{1,2}\\.\\s?(${SHORT_MONTHS})\\.`, SHORT_MONTH_DATE.slice(0, -5)],
  [`\\b(${MONTHS})\\s\\d{4}\\b`, formatBerlin(MONDAY, 'monthYear')],
  [`\\b(${SHORT_MONTHS})\\.?\\s\\d{4}\\b`, SHORT_MONTH],
  [`\\b(${WEEKDAYS})\\b`, 'Montag'],
  ['\\b\\d{1,2}\\.\\d{1,2}\\.\\d{4}\\b', DATE],
  ['\\b\\d{1,2}\\.\\d{1,2}\\.\\d{2}\\b', formatBerlin(MONDAY, 'shortYearDate')],
  ['\\b\\d{1,2}\\.\\d{1,2}\\.(?!\\d)', DATE.slice(0, 6)],
  ['\\b\\d{2}\\.\\d{4}\\b', DATE.slice(3)],
  ['\\b\\d{4}-\\d{2}-\\d{2}\\b', MONDAY],
  ['\\b\\d{1,2}:\\d{2}:\\d{2}\\b', '08:00:00'],
  ['\\b\\d{1,2}:\\d{2}\\b', '08:00'],
  ['\\bKW\\s?\\d{1,2}\\b', WEEK.title],
  // The week's target counts from the test people's entry, which is the run day.
  ['^Soll: (\\d+ Std\\.( \\d+ Min\\.)?|\\d+ Min\\.)$', WEEK_TARGET],
  // A year that stands alone in its text, as in „Urlaubsanspruch 2026“.
  ['^20\\d{2}$', MONDAY.slice(0, 4)],
  [`\\bvor\\s(\\d+|einer|einem|wenigen)\\s(${UNITS})\\b`, 'vor 1 Minute'],
  [`\\bin\\s(\\d+|einer|einem)\\s(${UNITS})\\b`, 'in 1 Tag'],
  // A range of days, inside one month („12.–16.01.“) or across two („29.12.–02.01.“), once the patterns above made its end Monday.
  ['\\b\\d{1,2}\\.(\\d{1,2}\\.)?–\\d{1,2}\\.\\d{1,2}\\.', WEEK.range],
];

// Normalize whole ranges last. Otherwise the individual date patterns turn Sunday back into Monday.
const CALENDAR_WEEK_TEXT: readonly (readonly [string, string])[] = [
  // The desktop week, inside one month („12.–18. Januar 2026“) or across two („28. Dezember – 3. Januar 2027“).
  // The phone's compact week („12.–18.1.“) is a numeric range, which the clock text already made the Wochenzahlen' range.
  [
    `\\b\\d{1,2}\\.(\\s(${MONTHS})\\s)?–\\s?\\d{1,2}\\.\\s(${MONTHS})\\s\\d{4}`,
    `${DATE_SEGMENTS.day}.–${formatBerlin(SUNDAY, 'longDate')}`,
  ],
  ['\\bKW\\s?\\d{1,2}(–\\d{1,2})?\\b', WEEK.title],
];

/** The clock-text patterns a reference applies, in order: a calendar week's labels last. */
export function standInPatterns(calendarWeek: boolean): readonly (readonly [string, string])[] {
  return calendarWeek ? [...CLOCK_TEXT, ...CALENDAR_WEEK_TEXT] : CLOCK_TEXT;
}

/**
 * Replaces run-specific strings (e-mail addresses, the join code) and
 * clock-derived text in the rendered page, and keeps replacing it when the
 * page re-renders. Inputs keep their element; only their shown value changes.
 * A calendar week also replaces its range, week number and day numbers.
 */
async function normalizeText(
  page: Page,
  replacements: readonly (readonly [string, string])[],
  calendarWeek: boolean,
): Promise<void> {
  await page.evaluate(
    ({ exact, patterns, segmentStandIns, boardDates }) => {
      const compiled = patterns.map(
        ([source, replacement]) => [new RegExp(source, 'g'), replacement] as const,
      );
      const shortDate = (date: string) => date.replace(/\b0/g, '');
      const rewrite = (value: string, node: Node): string => {
        const segment = node.parentElement?.getAttribute('data-segment');
        const part = segment && segmentStandIns[segment];
        if (part && value.trim()) return part;
        if (boardDates && /^heute (Mo|Di|Mi|Do|Fr|Sa|So) \d{1,2}\.\d{1,2}\.$/.test(value))
          return 'heute Mo ' + shortDate(boardDates.Mo ?? '');
        if (boardDates && /^\d{1,2}$/.test(value) && node.parentElement?.closest('button[data-week-date]')) {
          const weekday = node.parentElement.closest('button')?.textContent?.slice(0, 2);
          const date = weekday && boardDates[weekday];
          if (date) return String(Number(date.slice(0, 2)));
        }
        // Preserve the short dates on the phone and padded dates on the board.
        if (boardDates && /^\d{1,2}\.\d{1,2}\.$/.test(value.trim())) {
          const heading = node.parentElement?.closest('[data-board-column], [data-week-date]');
          const weekday = heading?.textContent?.slice(0, 2);
          const date = weekday && boardDates[weekday];
          if (date) return heading?.hasAttribute('data-week-date') ? shortDate(date) : date;
        }
        let next = value;
        for (const [from, to] of exact) next = next.split(from).join(to);
        for (const [pattern, to] of compiled) next = next.replace(pattern, to);
        return next;
      };
      const visit = (root: Node): void => {
        // A TreeWalker never yields its own root, so a changed or added bare Text node is rewritten here.
        if (root.nodeType === Node.TEXT_NODE) {
          const value = root.nodeValue ?? '';
          const next = rewrite(value, root);
          if (next !== value) root.nodeValue = next;
          return;
        }
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const value = node.nodeValue ?? '';
          const next = rewrite(value, node);
          if (next !== value) node.nodeValue = next;
        }
        const element = root instanceof Element ? root : root.parentElement;
        for (const field of element?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
          'input, textarea',
        ) ?? []) {
          const next = rewrite(field.value, field);
          if (next !== field.value) field.value = next;
        }
      };
      // The week chart marks the run day's weekday. Every other stand-in is a Monday, so Monday carries the mark.
      const markMonday = (): void => {
        for (const today of document.querySelectorAll('[data-week-chart-day][aria-current="date"]')) {
          const monday = today.parentElement?.parentElement?.querySelector('[data-week-chart-day]');
          if (!monday || monday === today) continue;
          today.removeAttribute('aria-current');
          monday.setAttribute('aria-current', 'date');
        }
      };
      visit(document.body);
      markMonday();
      window.__visualReferenceObserver?.disconnect();
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          if (record.type === 'characterData') visit(record.target);
          for (const added of record.addedNodes) visit(added);
        }
        markMonday();
      });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true });
      window.__visualReferenceObserver = observer;
    },
    {
      exact: replacements,
      patterns: standInPatterns(calendarWeek),
      segmentStandIns: DATE_SEGMENTS,
      boardDates: calendarWeek ? BOARD_DATES : null,
    },
  );
}

/**
 * Holds the page's wall clock at the moment of the call from its next navigation on, while its
 * timers keep running: every count the app derives from the clock (useWallClockTick, such as the
 * verification page's resend wait) shows the same value in every capture, however slow the machine.
 * Date-derived text still gets its stand-in.
 */
export async function holdWallClock(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date());
}

/** The page body inside the main landmark, the content a reference waits for. */
export function pageBody(main: Locator): Locator {
  return main.locator('[data-page-body]');
}

/**
 * Waits until the page shows its settled content: React hydrated every
 * element (`hydrated`: no server HTML left that a client render still
 * changes), the busy signals clear (`settled`: no skeleton, spinner, busy
 * region or route refresh), the app's fonts drawn, the clock launcher ready.
 */
export async function settlePage(page: Page, ready: Locator): Promise<void> {
  await expect(ready).toBeVisible();
  await hydrated(page);
  await settled(page);
  const launcher = clockInLauncher(page);
  if (await launcher.count()) await expect(launcher).toBeEnabled();
  await showAppFonts(page);
}

/**
 * The normalized text the viewport shows, one line per visible text node in
 * document order. A changed word can stay under the pixel tolerance; this
 * text cannot. The page's text leaves out the shell's, and the shell's leaves out
 * main's, so the text of neither, such as a banner's, stands in both. The shell's ends with
 * where its navigation leads and the look of the current entry.
 */
async function viewportText(page: Page, region?: Region): Promise<string> {
  const text = await page.evaluate(
    (other) => {
      const lines: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = (node.nodeValue ?? '').replace(/\s+/g, ' ').trim();
        const parent = node.parentElement;
        if (!text || !parent?.checkVisibility({ visibilityProperty: true })) continue;
        if (other && parent.closest(other)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const shown = [...range.getClientRects()].some(
          (rect) =>
            rect.width > 0 &&
            rect.height > 0 &&
            rect.bottom > 0 &&
            rect.right > 0 &&
            rect.top < window.innerHeight &&
            rect.left < window.innerWidth,
        );
        if (shown) lines.push(text);
      }
      return `${lines.join('\n')}\n`;
    },
    region && otherSide(region),
  );
  return region === 'shell' ? text + (await navigationText(page)) : text;
}

const DESTINATION = 'Entry: ';
const CURRENT_ENTRY = 'Current entry: ';

/** Where each entry of the navigation leads, one line each, and the look of the current one. */
async function navigationText(page: Page): Promise<string> {
  const entries = await page.evaluate(navigationEntries, SHELL);
  return [
    ...entries.map(({ href }) => `${DESTINATION}${href}\n`),
    ...entries.filter(({ current }) => current).map(({ look }) => `${CURRENT_ENTRY}${look}\n`),
  ].join('');
}

/** The accepted text of the shell reference `name`. */
function shellText(name: string): string {
  return readFileSync(test.info().snapshotPath(`${name}.txt`, { kind: 'snapshot' }), 'utf8');
}

/** What the lines of the shell reference `name` that start with `mark` say. */
const acceptedLines = (name: string, mark: string): string[] =>
  shellText(name)
    .split('\n')
    .filter((line) => line.startsWith(mark))
    .map((line) => line.slice(mark.length));

/** Where the entries of the shell reference `name` lead, so a page expects its mark from accepted entries. */
export const acceptedDestinations = (name: string): string[] => acceptedLines(name, DESTINATION);

/**
 * Holds the current entry, if the shell marks one, to the look accepted in the shell reference
 * `reference`, which shows an entry as current. It never writes: only an update of that reference
 * accepts a new look.
 */
export async function expectAcceptedCurrentEntry(page: Page, reference: string, on: string): Promise<void> {
  await expectEntryLook(page, acceptedLines(reference, CURRENT_ENTRY), `${on}, against ${reference}`);
}

/**
 * The app renders in its own fonts (app/layout.tsx). A capture of a system-font
 * fallback would record whatever fonts the machine has installed, so every
 * reference first proves that the body text and the page heading compute to
 * them and that the browser draws them.
 */
async function expectAppTypography(page: Page): Promise<void> {
  await showAppFonts(page);
  const typography = await page.evaluate(() => {
    const leadingFamily = (element: Element): string =>
      (getComputedStyle(element).fontFamily.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '');
    const heading = document.querySelector('main h1');
    return {
      body: leadingFamily(document.body),
      heading: heading ? leadingFamily(heading) : 'no page heading',
    };
  });
  expect(typography, 'body text and page heading render in their fonts').toEqual({
    body: 'textFont',
    heading: 'headingFont',
  });
}

/** The reference image `name` of the running test. */
function referenceImage(name: string): string {
  return test.info().snapshotPath(`${name}.png`, { kind: 'screenshot' });
}

/**
 * Prepares the reference image `name` for an update run. It removes the image when its text
 * reference is missing or differs from `text`, or when `capture` breaks the window cap against it
 * (lib/testing/visual-local-change.ts), so the screenshot writes it anew: an update rewrites an image
 * only past its whole-image tolerance, and a changed word or element alone can stay under it. It
 * returns the step that puts the image back as it was, so a failed capture leaves no reference of
 * its own.
 */
function prepareImageUpdate(name: string, text: string, capture: Buffer): () => void {
  const textReference = test.info().snapshotPath(`${name}.txt`, { kind: 'snapshot' });
  const image = referenceImage(name);
  const original = existsSync(image) ? readFileSync(image) : undefined;
  if (
    !existsSync(textReference) ||
    readFileSync(textReference, 'utf8') !== text ||
    (original !== undefined && densestWindow(capture, original).pixels > MAX_WINDOW_PIXELS)
  )
    rmSync(image, { force: true });
  return () => {
    if (original === undefined) rmSync(image, { force: true });
    else writeFileSync(image, original);
  };
}

const CAPTURE: PageScreenshotOptions = { animations: 'disabled', caret: 'hide', scale: 'css' };

/** Proves the app's fonts and puts the constant stand-ins in, before the comparisons of a view. */
export async function prepareComparison(
  page: Page,
  replacements: readonly (readonly [string, string])[],
  calendarWeek = false,
): Promise<void> {
  await expectAppTypography(page);
  await normalizeText(page, replacements, calendarWeek);
}

/**
 * Compares the viewport of a prepared page with its reference image and its visible text with the text
 * reference beside it. With a `region`, the other side of the app page is lifted off first and its place
 * stays empty. The whole-image tolerance only absorbs anti-aliasing,
 * and no small window may hold more than a few differing pixels
 * (lib/testing/visual-local-change.ts): a moved, recoloured, restyled or missing
 * element exceeds them, and a changed word fails the exact text comparison. An
 * update writes the image anew whenever its text changed or it breaks the window cap.
 */
export async function expectReference(page: Page, name: string, region?: Region): Promise<void> {
  if (!region) return compareReference(page, name);
  await withOtherLifted(page, region, () => compareReference(page, name, region));
}

async function compareReference(page: Page, name: string, region?: Region): Promise<void> {
  // Only an update run writes references; every other run compares as before.
  const update = test.info().config.updateSnapshots !== 'none';
  const before = update ? await viewportText(page, region) : undefined;
  const restoreImage =
    before === undefined ? () => {} : prepareImageUpdate(name, before, await page.screenshot(CAPTURE));
  let text: string;
  try {
    await expect(page).toHaveScreenshot(`${name}.png`, {
      ...CAPTURE,
      maxDiffPixelRatio: MAX_DIFFERING_SHARE,
    });
    const window = densestWindow(await page.screenshot(CAPTURE), readFileSync(referenceImage(name)));
    expect(
      window.pixels,
      `${name}: the ${WINDOW} px window at x ${window.x}, y ${window.y} differs from the reference in at most ${MAX_WINDOW_PIXELS} pixels`,
    ).toBeLessThanOrEqual(MAX_WINDOW_PIXELS);
    text = await viewportText(page, region);
    // The image was kept or dropped for the text read before it: text that changed during the
    // capture could pair an old image with a new text reference, so the update fails instead.
    if (before !== undefined) expect(text, `${name}: the text held still during the capture`).toBe(before);
  } catch (error) {
    // Never derive a reference from a failed run: the image goes back as it was.
    restoreImage();
    throw error;
  }
  expect(text).toMatchSnapshot(`${name}.txt`);
}

/**
 * Compares the shell around a page with the shell's own reference `name` and never writes it, so a
 * page that disturbs the shell fails and an update of that page cannot accept it. `atRest` first
 * draws the current entry like the others, as that reference does.
 */
export async function expectShellReference(
  page: Page,
  name: string,
  { atRest, on }: { atRest: boolean; on: string },
): Promise<void> {
  const compare = async (): Promise<void> => {
    const shown = await page.screenshot(CAPTURE);
    const reference = readFileSync(referenceImage(name));
    const window = densestWindow(shown, reference);
    const { width, height } = page.viewportSize() ?? DESKTOP;
    const differs = window.pixels > MAX_WINDOW_PIXELS || window.total > width * height * MAX_DIFFERING_SHARE;
    if (differs) {
      await test.info().attach(`${on}-shell-actual.png`, { body: shown, contentType: 'image/png' });
      await test.info().attach(`${on}-shell-expected.png`, { body: reference, contentType: 'image/png' });
    }
    expect(
      differs && `${window.total} px differ, most in the ${WINDOW} px window at x ${window.x}, y ${window.y}`,
      `${on}: the shell looks like its reference ${name}. After an accepted shell change, update that one first`,
    ).toBe(false);
    expect(await viewportText(page, 'shell'), `${on}: the shell reads like its reference ${name}`).toBe(
      shellText(name),
    );
  };
  await withOtherLifted(page, 'shell', () => (atRest ? withCurrentEntryAtRest(page, compare) : compare()));
}
