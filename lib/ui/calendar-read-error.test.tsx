import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { CalendarReadError } from '@/components/kalender/calendar-read-error';
import { OfficeStartFrame } from '@/components/dashboard/office-start-frame';
import { inertRouter } from '@/lib/testing/inert-router';

for (const kind of ['preferences_failed', 'members_failed', 'window_failed'] as const) {
  for (const embedded of [false, true]) {
    test(`${kind} keeps one calendar title and retry in the ${embedded ? 'Start' : 'standalone'} body`, () => {
      const calendar = <CalendarReadError kind={kind} embedded={embedded} />;
      const html = renderToStaticMarkup(
        <AppRouterContext.Provider value={inertRouter}>
          {embedded ? (
            <OfficeStartFrame pane="calendar" switcher={null} calendar={calendar} tasks={null} />
          ) : (
            calendar
          )}
        </AppRouterContext.Provider>,
      );
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(html.match(/data-page-body=/g)).toHaveLength(1);
      expect(html.match(/role="alert"/g)).toHaveLength(1);
      expect(html.match(/Erneut versuchen/g)).toHaveLength(1);
      expect(html.includes('data-pattern="list-page"')).toBe(!embedded);
      expect(html.includes('data-pattern-region="results"')).toBe(!embedded);
      if (embedded) expect(html).not.toContain('data-pattern-region=');
    });
  }
}
