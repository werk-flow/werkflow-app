import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { FormLayout, FormPair } from '@/components/shared/form-layout';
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
