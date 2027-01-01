import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { MetadataSection, type MetadataField } from '@/components/shared/metadata-section';
import { RecordRow } from '@/components/shared/record-rows';

/** How many links and buttons the markup holds. */
const controls = (markup: string) => markup.match(/<(?:a|button)\b/g)?.length ?? 0;

const fields: MetadataField[] = [
  {
    label: 'Name',
    value: 'Anna Beispiel',
    editableConfig: { type: 'text', currentValue: 'Anna Beispiel', onSave: async () => undefined },
  },
];

test('facts a person may only read offer no edit control, although their fields name one', () => {
  const facts = (isEditable: boolean) =>
    [
      <MetadataSection key="compact" variant="compact" isEditable={isEditable} fields={fields} />,
      <MetadataSection key="card" isEditable={isEditable} fields={fields} />,
    ].map((section) => renderToStaticMarkup(section));
  for (const editable of facts(true)) expect(controls(editable)).toBe(1);
  for (const readOnly of facts(false)) {
    expect(readOnly).toContain('Anna Beispiel');
    expect(controls(readOnly)).toBe(0);
  }
});

test('a record that loads holds no link and no edit control of what it showed before', () => {
  const link = { href: '/auftraege/job-1' };
  const record = (loading: boolean) => [
    <RecordRow
      key="dated"
      kind="dated"
      loading={loading}
      date="12.12.2026"
      title="Heizung warten"
      status="Geplant"
      link={link}
    />,
    <RecordRow
      key="file"
      kind="file"
      loading={loading}
      icon="document"
      title="Wartungsbericht"
      link={link}
    />,
    <MetadataSection key="facts" variant="compact" loading={loading} isEditable fields={fields} />,
  ];
  for (const part of record(false)) expect(controls(renderToStaticMarkup(part)), part.key ?? '').toBe(1);
  for (const part of record(true)) expect(controls(renderToStaticMarkup(part)), part.key ?? '').toBe(0);
});
