import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { fieldRecordLoading } from '@/components/shared/field-record-loading';

test('both field visit positions reserve the gap between route and call without offering a live action', () => {
  const html = renderToStaticMarkup(fieldRecordLoading((tracks) => tracks));
  const quick = '[data-pattern-region="quick"]';
  const divider = '.mx-auto.h-full.w-2.bg-background';
  for (const visit of ['[class~="min-[72rem]:hidden"]', '[data-pattern-region="facts"]']) {
    let count = 0;
    new HTMLRewriter()
      .on(`${visit} ${quick} > ${divider}`, {
        element() {
          count += 1;
        },
      })
      .transform(html);
    expect(count, visit).toBe(1);
  }
  expect(html).not.toMatch(/<(button|a)\b/);
});
