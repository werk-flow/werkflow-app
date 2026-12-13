// Component contract: an empty state says what is empty, why, and one next
// step: an action the role may take, the step in words, a reset for a filter
// that matched nothing, or that the work is done (AGENTS.md virtue 1, E17
// ledger S8). The type refuses an empty state without a reason or without
// exactly one next step; the `@ts-expect-error` lines fail `typecheck` the
// day the type accepts one.
import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';

const reset = (): void => undefined;

test('the type requires a reason and exactly one next step', () => {
  const refused = [
    // @ts-expect-error: no reason
    <EmptyState key="no-reason" title="Noch keine Aufträge" nextStep="Lege den ersten an." />,
    // @ts-expect-error: no next step
    <EmptyState key="no-step" title="Noch keine Aufträge" reason="Es gibt noch keinen Auftrag." />,
    // @ts-expect-error: two next steps
    <EmptyState
      key="two"
      title="Keine Aufträge gefunden"
      reason="Nichts passt."
      nextStep="Suche anders."
      onReset={reset}
    />,
    // @ts-expect-error: a done state offers no action
    <EmptyState
      key="done-action"
      title="Alles erledigt."
      reason="Nichts offen."
      done
      action={<Button>Neu</Button>}
    />,
    // @ts-expect-error: a reset label without a reset
    <EmptyState
      key="label"
      title="Noch keine Aufträge"
      reason="Leer."
      nextStep="Lege einen an."
      resetLabel="Leeren"
    />,
    // @ts-expect-error: the compact line carries no icon
    <EmptyState key="icon" size="compact" icon={Button} title="Kein Eintrag." reason="Leer." done />,
  ];
  expect(refused).toHaveLength(6);
});

test('a region says title, reason and the step in words', () => {
  const html = renderToStaticMarkup(
    <EmptyState
      title="Noch keine Kunden"
      reason="Es gibt noch keinen Kunden."
      nextStep="Lege den ersten an."
    />,
  );
  expect(html).toContain('Noch keine Kunden');
  expect(html).toContain('Es gibt noch keinen Kunden. Lege den ersten an.');
  expect(html).not.toContain('data-slot="empty-state-reset"');
});

test('a region renders its action', () => {
  const html = renderToStaticMarkup(
    <EmptyState
      title="Noch keine Kunden"
      reason="Es gibt noch keinen Kunden."
      action={<Button>Kunde hinzufügen</Button>}
    />,
  );
  expect(html).toContain('Kunde hinzufügen');
});

test('a filtered region offers „Filter zurücksetzen“, or the label its search names', () => {
  const filters = renderToStaticMarkup(
    <EmptyState
      title="Keine Kunden gefunden"
      reason="Zu Suche und Filtern passt kein Kunde."
      onReset={reset}
    />,
  );
  expect(filters).toMatch(/data-slot="empty-state-reset"[^>]*>Filter zurücksetzen</);
  const search = renderToStaticMarkup(
    <EmptyState
      title="Keine Kunden gefunden"
      reason="Zu deiner Suche passt kein Kunde."
      resetLabel="Suche leeren"
      onReset={reset}
    />,
  );
  expect(search).toMatch(/data-slot="empty-state-reset"[^>]*>Suche leeren</);
});

test('a compact line offers its reset as a button inside the line', () => {
  const html = renderToStaticMarkup(
    <EmptyState
      size="compact"
      title="Keine Artikel gefunden."
      reason="Nichts passt."
      resetLabel="Suche leeren"
      onReset={reset}
    />,
  );
  expect(html).toMatch(
    /^<p data-slot="empty-state"[^>]*>Keine Artikel gefunden\. Nichts passt\. <button type="button"/,
  );
  expect(html).toContain('>Suche leeren</button>');
});

test('a compact title without its own stop still ends as a sentence before the reason', () => {
  const plain = renderToStaticMarkup(
    <EmptyState size="compact" title="Keine Termine" reason="Der Tag ist frei." done />,
  );
  expect(plain).toContain('>Keine Termine. Der Tag ist frei.<');
  const asked = renderToStaticMarkup(
    <EmptyState size="compact" title="Noch nichts da?" reason="Leer." nextStep="Lege etwas an." />,
  );
  expect(asked).toContain('>Noch nichts da? Leer. Lege etwas an.<');
});

test('a done region shows its check and no step', () => {
  const html = renderToStaticMarkup(
    <EmptyState title="Alles erledigt." reason="Keine Aufgabe wartet auf dich." done />,
  );
  expect(html).toContain('lucide-circle-check');
  expect(html).toContain('Keine Aufgabe wartet auf dich.');
  expect(html).not.toContain('<button');
});
