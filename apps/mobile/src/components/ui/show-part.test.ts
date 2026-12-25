import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useParts } from './show-part';

test('a part comes to the top of its screen from where it stands in the content, without motion', () => {
  const scrolled: unknown[] = [];
  const drawn: ReturnType<typeof useParts<{ scrollTo: (to: unknown) => void }, string>>[] = [];
  function Probe() {
    drawn.push(useParts());
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  const [parts] = drawn;
  if (!parts) throw new Error('The screen was not drawn.');
  const card = {
    measureLayout: (content: string, found: (x: number, y: number) => void) =>
      content === 'content' ? found(16, 480) : undefined,
  };
  // Before the phone drew the screen, and for a part that is gone, nothing moves.
  parts.show(card);
  parts.content.current = 'content';
  parts.view.current = { scrollTo: (to) => void scrolled.push(to) };
  parts.show(null);
  expect(scrolled).toEqual([]);
  parts.show(card);
  expect(scrolled).toEqual([{ y: 480, animated: false }]);
});
