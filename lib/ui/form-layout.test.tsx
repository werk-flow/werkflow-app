import { expect, test } from 'bun:test';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FormGroupsLayout, FormLayout, FormPair } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

const header = { title: 'Rückruf', back: { label: 'Anfragen', href: '/anfragen' } };
const submit = { label: 'Speichern', pending: false };
const ready = {
  kind: 'ready',
  sections: [
    {
      title: 'Kontakt',
      fields: (
        <FormPair>
          <Field label="Name">
            <Input />
          </Field>
          <Field label="Betrieb">
            <Input />
          </Field>
        </FormPair>
      ),
    },
  ],
  onSubmit: () => undefined,
  submit,
} as const;

function regions(markup: string) {
  return Array.from(markup.matchAll(/data-pattern-region="([^"]+)"/g), (match) => match[1]);
}

test('the page form and placeholder keep the same section and action order', () => {
  const page = renderToStaticMarkup(<FormLayout header={header} state={ready} />);
  const loading = renderToStaticMarkup(
    <FormLayout
      header={header}
      state={{
        kind: 'loading',
        sections: [
          {
            title: 'Kontakt',
            fields: (
              <FormPair>
                <Skeleton />
                <Skeleton />
              </FormPair>
            ),
          },
        ],
        submit,
      }}
    />,
  );
  for (const html of [page, loading]) {
    expect(html.match(/data-pattern="form"/g)).toHaveLength(1);
    expect(regions(html)).toEqual(['header', 'fields', 'heading', 'content', 'actions']);
    expect(html).toContain('href="/anfragen"');
  }
  expect(page.match(/type="submit"/g)).toHaveLength(1);
  expect(page.match(/\bbg-primary\b(?= )/g)).toHaveLength(1);
  expect(loading).not.toContain('type="submit"');
  expect(loading).not.toContain('<input');
});

test('a failed save stays in the form, with feedback before the one submit', () => {
  const form = renderToStaticMarkup(
    <FormLayout
      dialog={{ onCancel: () => undefined }}
      state={{ ...ready, error: 'Versuch es noch einmal.' }}
    />,
  );
  expect(regions(form)).toEqual(['fields', 'heading', 'content', 'feedback', 'actions']);
  expect(form).toContain('<form data-pattern="form"');
  expect(form).toContain('data-slot="dialog-body"');
  expect(form).toContain('data-slot="dialog-footer"');
  expect(form).toContain('role="alert"');
  expect(form.indexOf('Abbrechen')).toBeLessThan(form.indexOf('Speichern'));
  expect(form.match(/type="submit"/g)).toHaveLength(1);
});

test('a choice of actions fills none, sends its value and leaves Enter without a default', () => {
  const choice = (pendingValue: string | null) =>
    renderToStaticMarkup(
      <FormLayout
        dialog={{ onCancel: () => undefined }}
        state={{
          ...ready,
          submit: {
            label: 'Art der Rückmeldung',
            name: 'kind',
            choices: [
              { label: 'Zusagen', value: 'accept' },
              { label: 'Absagen', value: 'decline' },
            ],
            pending: pendingValue !== null,
            pendingValue,
          },
        }}
      />,
    );
  const buttons = (html: string) => html.match(/<button[^>]*type="submit"[^>]*>/g) ?? [];
  const [first, ...choices] = buttons(choice(null));
  // The browser presses the first submit on Enter: a disabled one sends nothing.
  expect(first).toContain('disabled=""');
  expect(first).toContain('hidden=""');
  expect(choices.every((tag) => tag.includes('name="kind"'))).toBe(true);
  expect(choices.map((tag) => /value="([^"]+)"/.exec(tag)?.[1])).toEqual(['accept', 'decline']);
  expect(choice(null)).toContain('aria-label="Art der Rückmeldung"');
  expect(choice(null).match(FILLED)).toBeNull();
  expect(buttons(choice('decline')).every((tag) => tag.includes('disabled=""'))).toBe(true);
});

test('failed and empty reads keep navigation without offering an unusable save', () => {
  const empty = renderToStaticMarkup(
    <FormLayout
      header={header}
      state={{
        kind: 'empty',
        empty: {
          title: 'Kein Kontakt',
          reason: 'Es ist kein Kontakt hinterlegt.',
          nextStep: 'Wähle eine andere Anfrage.',
        },
      }}
    />,
  );
  const failed = renderToStaticMarkup(
    <FormLayout
      header={header}
      state={{ kind: 'failed', message: 'Der Kontakt konnte nicht geladen werden.', retry: () => undefined }}
    />,
  );
  for (const html of [empty, failed]) {
    expect(regions(html)).toEqual(['header', 'fields']);
    expect(html).toContain('href="/anfragen"');
    expect(html).not.toContain('type="submit"');
  }
  expect(empty).toContain('Wähle eine andere Anfrage.');
  expect(failed).toContain('Erneut versuchen');
});

const area = { title: 'Zeiterfassung', nav: <nav aria-label="Einstellungsbereiche" /> };
const field = (label: string) => (
  <Field label={label}>
    <Input />
  </Field>
);
const edit = (label: string, fields = field('Name')) =>
  ({
    kind: 'ready',
    sections: [{ fields }],
    submit: { label, pending: false },
    onSubmit: () => undefined,
  }) as const;
type Group = ComponentProps<typeof FormGroupsLayout>['groups'][number];
const renderGroup = (group: Group) =>
  renderToStaticMarkup(<FormGroupsLayout header={area} groups={[group]} />);
const FILLED = /\bbg-primary\b(?= )/g;

/** The opening and closing form tags, in order: „nested“ would read open, open. */
const formTags = (markup: string) =>
  Array.from(markup.matchAll(/<(\/?)form\b/g), (match) => match[1] || 'open');

test('a page of groups keeps its forms side by side and fills only the button it names', () => {
  const groups = [
    { id: 'rule', title: 'Pausenregel', state: edit('Zeiterfassung speichern') },
    { id: 'region', title: 'Feiertagskalender', state: edit('Feiertagskalender speichern') },
    { id: 'link', title: 'Zeitkonten', state: { kind: 'read', content: 'Zeitkonto' } },
  ] as const;
  const named = renderToStaticMarkup(<FormGroupsLayout header={area} groups={groups} primary="rule" />);
  const none = renderToStaticMarkup(<FormGroupsLayout header={area} groups={groups} />);
  for (const html of [named, none]) {
    expect(formTags(html)).toEqual(['open', '/', 'open', '/']);
    expect(html.match(/data-pattern="form"/g)).toHaveLength(1);
    expect(regions(html).filter((region) => !['heading', 'content'].includes(region ?? ''))).toEqual([
      'header',
      'fields',
    ]);
    const forms = Array.from(html.matchAll(/<form [^>]*>/g), (match) => match[0]);
    expect(forms.map((form) => /aria-label="([^"]+)"/.exec(form)?.[1])).toEqual([
      'Pausenregel',
      'Feiertagskalender',
    ]);
    // A press before the page is interactive must not write the values into the address.
    expect(forms.filter((form) => !form.includes('method="post"'))).toEqual([]);
    expect(html).not.toContain('Abbrechen');
    expect(html).not.toContain('aria-label="Pfad"');
  }
  expect(named.match(FILLED)).toHaveLength(1);
  expect(none.match(FILLED)).toBeNull();
});

test('a group keeps its title and description in every state and offers a save only when it can save', () => {
  const failed = { kind: 'failed', message: 'Nicht geladen.', retry: () => undefined } as const;
  const empty = {
    kind: 'empty',
    empty: { title: 'Leer', reason: 'Nichts da.', nextStep: 'Lege etwas an.' },
  } as const;
  const loading = { kind: 'loading', sections: [{ fields: <Skeleton /> }] } as const;
  const render = (state: Group['state']) =>
    renderGroup({ id: 'rule', title: 'Pausenregel', description: 'Lege die Pausen fest.', state });
  for (const state of [{ kind: 'read', content: 'Wert' } as const, failed, empty]) {
    const html = render(state);
    expect(html).toContain('Pausenregel</h2>');
    expect(html).toContain('Lege die Pausen fest.');
    expect(html).not.toContain('<form');
    expect(html).not.toContain('type="submit"');
  }
  expect(render(failed)).toContain('Erneut versuchen');
  const reading = render(loading);
  expect(reading).toContain('aria-busy="true"');
  expect(reading).toContain('Lege die Pausen fest.');
  expect(reading).not.toContain('<button');
  expect(reading).toContain('Pausenregel</h2>');
  expect(reading).not.toContain('data-slot="form-group-actions"');
  expect(render({ ...loading, submit: { label: 'Speichern' } })).toContain('data-slot="form-group-actions"');
});

test('one transaction can hold several titled sections and explains a blocked save', () => {
  const html = renderGroup({
    id: 'company',
    title: 'Firmenangaben',
    state: {
      ...edit('Angaben speichern'),
      sections: [
        { title: 'Firma und Anschrift', fields: field('Ort') },
        { title: 'Kontakt', fields: field('Telefon') },
      ],
      submit: { label: 'Angaben speichern', pending: false, blockedReason: 'Wird noch geladen.' },
      secondary: { label: 'Zurück', onClick: () => undefined },
    },
  });
  expect(html).toContain('<form aria-label="Firmenangaben"');
  expect(Array.from(html.matchAll(/>([^<]+)<\/h2>/g), (match) => match[1])).toEqual([
    'Firma und Anschrift',
    'Kontakt',
  ]);
  const reason = /<p id="([^"]+)"[^>]*>Wird noch geladen\.<\/p>/.exec(html)?.[1];
  const save = /<button[^>]*type="submit"[^>]*>/.exec(html)?.[0];
  expect(save).toContain('disabled=""');
  expect(save).toContain(`aria-describedby="${reason}"`);
  expect(html.indexOf('Zurück')).toBeLessThan(html.indexOf('Angaben speichern</button>'));
});
