import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { CalendarReadError } from '@/components/kalender/calendar-read-error';
import { ListPanes, ListPanesPage } from '@/components/shared/list-panes';
import { inertRouter } from '@/lib/testing/inert-router';

for (const kind of ['preferences_failed', 'members_failed', 'window_failed'] as const) {
  for (const embedded of [false, true]) {
    test(`${kind} keeps one page title and retry in the ${embedded ? 'Start' : 'standalone'} body`, () => {
      const calendar = <CalendarReadError kind={kind} embedded={embedded} />;
      const html = renderToStaticMarkup(
        <AppRouterContext.Provider value={inertRouter}>
          {embedded ? (
            <ListPanesPage title="Start">
              <ListPanes tabs={<></>} shown="result" result={calendar} side={null} sideLabel="Was ansteht" />
            </ListPanesPage>
          ) : (
            calendar
          )}
        </AppRouterContext.Provider>,
      );
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(html.match(/data-page-body=/g)).toHaveLength(1);
      expect(html.match(/role="alert"/g)).toHaveLength(1);
      if (kind === 'members_failed')
        expect(html).toContain('Die Mitarbeiterliste ist gerade nicht erreichbar.');
      expect(html.match(/Erneut versuchen/g)).toHaveLength(1);
      expect(html.match(/data-pattern="list-page"/g)).toHaveLength(1);
      expect(html.match(/data-pattern-region="header"/g)).toHaveLength(1);
      expect(html.match(/data-pattern-region="results"/g)).toHaveLength(1);
    });
  }
}
