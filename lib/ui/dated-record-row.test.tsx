import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { RecordRow } from '@/components/shared/record-rows';

test('a visit reserves space for a status only when the row has one', () => {
  const placeholders = (status: string | null) => {
    const row = renderToStaticMarkup(
      <RecordRow kind="dated" visit loading date="" time=" " title="" status={status} />,
    );
    return row.match(/data-slot="skeleton"/g) ?? [];
  };
  // An empty fourth placeholder takes a flex gap away from the visit title.
  expect(placeholders(null), 'date, time and title').toHaveLength(3);
  expect(placeholders('Geplant'), 'date, time, title and status').toHaveLength(4);
});
