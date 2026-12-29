import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useParts } from './show-part';

test('a part comes to the top of its screen, a gap below it, without motion, and stays there until the person touches the page', () => {
  const scrolled: unknown[] = [];
  const drawn: ReturnType<typeof useParts<{ scrollTo: (to: unknown) => void }, string>>[] = [];
  function Probe() {
    drawn.push(useParts());
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  const [parts] = drawn;
  if (!parts) throw new Error('The screen was not drawn.');
  let y = 480;
  const card = {
    measureLayout: (content: string, found: (x: number, y: number) => void) =>
      content === 'content' ? found(16, y) : undefined,
  };
  // Before the phone drew the screen, and for a part that is gone, nothing moves.
  parts.show(card);
  parts.content.current = 'content';
  parts.view.current = { scrollTo: (to) => void scrolled.push(to) };
  parts.show(null);
  parts.contentChanged();
  expect(scrolled).toEqual([]);
  parts.show(card);
  expect(scrolled).toEqual([{ y: 464, animated: false }]);
  // A notice above it leaves with the answer.
  y = 320;
  parts.contentChanged();
  expect(scrolled.slice(1)).toEqual([{ y: 304, animated: false }]);
  // Nothing stands above the page's own start.
  y = 0;
  parts.contentChanged();
  expect(scrolled.slice(2)).toEqual([{ y: 0, animated: false }]);
  parts.touched();
  y = 160;
  parts.contentChanged();
  expect(scrolled).toHaveLength(3);
  const pending: ((x: number, y: number) => void)[] = [];
  const slow = {
    measureLayout: (_content: string, found: (x: number, y: number) => void) => void pending.push(found),
  };
  parts.show(slow);
  parts.touched();
  parts.show(slow);
  parts.contentChanged();
  pending[2]?.(0, 320);
  pending[1]?.(0, 480);
  pending[0]?.(0, 800);
  expect(scrolled.slice(3)).toEqual([{ y: 304, animated: false }]);
});
