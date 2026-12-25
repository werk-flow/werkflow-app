import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ArrowRight, Pencil } from 'lucide-react';
import { RecordPage } from '@/components/shared/record-page';

const frame = { number: 'AN-1', back: { href: '/anfragen', label: 'Anfragen' } };
const section = { title: 'Details', state: { kind: 'loading' } } as const;
const action = { label: 'Bearbeiten', icon: Pencil, onClick: () => undefined };

test('a record reserves its filled action for the next step', () => {
  const ready = renderToStaticMarkup(
    <RecordPage
      {...frame}
      state={{
        kind: 'ready',
        title: 'Rückruf',
        badges: <span>Offen</span>,
        action,
        main: section,
        facts: section,
        next: {
          title: 'Termin vereinbaren',
          action: { ...action, label: 'Planen', icon: ArrowRight },
          secondary: [action],
        },
      }}
    />,
  );
  const loading = renderToStaticMarkup(
    <RecordPage
      {...frame}
      state={{ kind: 'loading', main: section, facts: section, next: { label: 'Planen' } }}
    />,
  );
  for (const page of [ready, loading]) {
    expect(page).toContain('data-pattern="record-page"');
    expect(Array.from(page.matchAll(/data-pattern-region="([^"]+)"/g), (match) => match[1])).toEqual([
      'header',
      'main',
      'next',
      'heading',
      'content',
      'facts',
      'heading',
      'content',
    ]);
  }
  expect(loading).not.toContain('<button');
  expect(ready.match(/\bbg-primary\b(?= )/g)).toHaveLength(1);
  expect(ready.indexOf('bg-primary ')).toBeGreaterThan(ready.indexOf('data-pattern-region="next"'));
});

test('missing and failed reads keep the way back and the next step', () => {
  const empty = renderToStaticMarkup(
    <RecordPage
      {...frame}
      state={{
        kind: 'empty',
        empty: {
          title: 'Keine Anfrage',
          reason: 'Die Anfrage wurde entfernt.',
          nextStep: 'Gehe zurück zur Liste.',
        },
      }}
    />,
  );
  const failed = renderToStaticMarkup(
    <RecordPage
      {...frame}
      state={{ kind: 'failed', message: 'Lesen fehlgeschlagen', retry: () => undefined }}
    />,
  );
  for (const page of [empty, failed]) expect(page).toContain('href="/anfragen"');
  expect(empty).toContain('Gehe zurück zur Liste.');
  expect(failed).toContain('Erneut versuchen');
});

const standard = { variant: 'standard', back: frame.back, fallback: 'Anfrage' } as const;
const work = { id: 'details', ...section };
const edit = { ...action, id: 'edit' };

test('documents precede history in the shared record reading order', () => {
  const docs = { ...section, id: 'docs', title: 'Dokumente' };
  const history = { ...section, id: 'history', title: 'Verlauf' };
  const customer = { ...section, id: 'customer', title: 'Kunde' };
  const ready = { kind: 'ready', title: 'Rückruf' } as const;
  const request = (
    <RecordPage
      {...frame}
      state={{
        ...ready,
        badges: <span>Offen</span>,
        main: section,
        facts: section,
        side: { afterMain: docs },
        history,
      }}
    />
  );
  const files = { ...section, id: 'files', title: 'Dateien' };
  const record = (
    <RecordPage
      {...standard}
      state={{ ...ready, main: [work], facts: [customer], side: { afterMain: [docs] }, history: [history] }}
    />
  );
  const split = (
    <RecordPage
      {...standard}
      state={{
        ...ready,
        main: [work],
        facts: [customer],
        side: { afterMain: [docs], afterFacts: [files] },
        history: [history],
      }}
    />
  );
  expect(renderToStaticMarkup(split)).toMatch(
    /aria-label="Dateien".*aria-label="Kunde".*aria-label="Verlauf"/,
  );
  expect(renderToStaticMarkup(record)).toMatch(/aria-label="Kunde".*aria-label="Verlauf"/);
  for (const page of [request, record, split]) {
    expect(renderToStaticMarkup(page)).toMatch(/aria-label="Dokumente".*aria-label="Verlauf"/);
  }
});

test('a standard record needs neither a number nor placeholder actions or an empty track', () => {
  const ready = renderToStaticMarkup(
    <RecordPage
      {...standard}
      crumbs={[{ label: 'Projekt', href: '/auftraege/projekt/1' }]}
      state={{
        kind: 'ready',
        title: 'Rückruf',
        main: [work],
        side: { afterMain: [] },
        next: { title: 'Erledigt', detail: 'Die Anfrage ist abgeschlossen.' },
      }}
    />,
  );
  const loading = renderToStaticMarkup(
    <RecordPage {...standard} state={{ kind: 'loading', main: [work], next: {} }} />,
  );
  for (const page of [ready, loading]) {
    expect(page.match(/<h1\b/g)).toHaveLength(1);
    expect(page).not.toContain('Weitere Aktionen');
    expect(page).not.toContain('<button');
    expect(page).not.toContain('data-pattern-region="side"');
    expect(page).not.toContain('data-pattern-region="facts"');
    expect(page).toContain('>Details</h2>');
  }
  expect(ready).toContain('href="/auftraege/projekt/1"');
  expect(ready).toContain('>Erledigt</h2>');
  expect(ready).toContain('Die Anfrage ist abgeschlossen.');
});

test('a phone shows the short number in the path, and each width reads one label', () => {
  const frame = { variant: 'standard', back: standard.back, number: 'Übergabe AUF-1' } as const;
  for (const state of [{ kind: 'ready', title: 'Rückruf' }, { kind: 'loading' }] as const) {
    const path = (phone: { phoneNumber?: string }) =>
      renderToStaticMarkup(<RecordPage {...frame} {...phone} state={state} />).match(/<nav.*?<\/nav>/)?.[0];
    expect(path({ phoneNumber: 'AUF-1' })).toMatch(
      /<span class="md:hidden">AUF-1<\/span><span class="max-md:hidden">Übergabe AUF-1<\/span>/,
    );
    expect(path({}), 'without a short number the one label shows everywhere').toMatch(
      /[^>]*text-foreground">Übergabe AUF-1<\/span>/,
    );
  }
});

test('a loading next step keeps the room of the sentences it usually shows, unseen and unread', () => {
  const next = { detail: 'Inhalte auswählen und prüfen.', hint: 'Wähle zuerst einen Inhalt aus.' };
  const page = renderToStaticMarkup(
    <RecordPage {...standard} state={{ kind: 'loading', main: [work], next }} />,
  );
  for (const text of [next.detail, next.hint])
    expect(page).toMatch(
      new RegExp(`data-slot="skeleton" aria-hidden="true"[^>]*><span class="invisible">${text}<`),
    );
});

test('a pending menu command stays visible beside its focusable trigger after the menu closes', () => {
  const page = renderToStaticMarkup(
    <RecordPage
      {...standard}
      state={{ kind: 'ready', title: 'Rückruf', menu: [{ ...edit, pending: true }] }}
    />,
  );
  expect(page).toContain('aria-label="Weitere Aktionen"');
  expect(page).toContain('role="status"');
  expect(page).toContain('aria-label="Bearbeiten"');
  expect(page).toContain('data-slot="spinner"');
  expect(page).not.toContain('disabled=""');
});

test('one next step can submit its own form while a quick command reports its own pending state', () => {
  const page = renderToStaticMarkup(
    <RecordPage
      {...standard}
      state={{
        kind: 'ready',
        title: 'Rückruf',
        main: [work],
        quick: [{ ...edit, pending: true }],
        next: {
          title: 'Speichern',
          action: { form: 'notiz', icon: Pencil, label: 'Speichern' },
          secondary: [{ ...edit, pending: true }],
        },
      }}
    />,
  );
  expect(page.match(/aria-busy="true"/g)).toHaveLength(2);
  expect(page.match(/disabled=""/g)).toHaveLength(2);
  expect(page).toContain('form="notiz"');
  expect(page).toContain('type="submit"');
  expect(page.match(/\bbg-primary\b(?= )/g)).toHaveLength(1);
});

test('the standard record pairs actions with inert placeholders and keeps real link destinations', () => {
  const call = {
    id: 'call',
    label: 'Anrufen',
    icon: Pencil,
    href: 'tel:+4930123',
    accessibleName: 'Büro anrufen',
  };
  const jump = { id: 'details', label: 'Details', icon: ArrowRight, href: '#details' };
  const next = { title: 'Prüfen', action: jump, secondary: [edit], feedback: <p>Hinweis zum Schritt</p> };
  const ready = renderToStaticMarkup(
    <RecordPage
      {...standard}
      state={{
        kind: 'ready',
        title: 'Rückruf',
        action: edit,
        quick: [call],
        main: [work],
        next,
      }}
    />,
  );
  const loading = renderToStaticMarkup(
    <RecordPage {...standard} state={{ kind: 'loading', action: edit, quick: [call], main: [work], next }} />,
  );
  const waiting = renderToStaticMarkup(
    <RecordPage
      {...standard}
      state={{ kind: 'ready', title: 'Rückruf', next: { ...next, kind: 'loading' as const } }}
    />,
  );
  const regions = (page: string) =>
    Array.from(page.matchAll(/data-pattern-region="([^"]+)"/g), (match) => match[1]);
  expect(regions(loading)).toEqual(regions(ready));
  for (const page of [loading, waiting]) {
    expect(page).not.toContain('<button');
    expect(page).not.toContain('href="#details"');
    expect(page).not.toContain('Hinweis zum Schritt');
    expect(page).toContain('data-slot="skeleton"');
  }
  expect(ready).toContain('href="tel:+4930123"');
  expect(ready).toContain('aria-label="Büro anrufen"');
  expect(ready).toContain('href="#details"');
  expect(ready).toContain('id="details" tabindex="-1"');
});
