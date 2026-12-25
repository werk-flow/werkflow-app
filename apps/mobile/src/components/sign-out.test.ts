import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useSignOut } from './sign-out';

test('two taps before the next drawing are one sign-out, and after „Abbrechen“ the next tap asks again', async () => {
  const held = Promise.withResolvers<boolean>();
  let asked = 0;
  const drawn: ReturnType<typeof useSignOut>[] = [];
  function Probe() {
    drawn.push(useSignOut(() => ((asked += 1), held.promise)));
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  const [button] = drawn;
  if (!button) throw new Error('The button was not drawn.');
  const taps = [button.signOut(), button.signOut()];
  expect(asked).toBe(1);
  held.resolve(false);
  await Promise.all(taps);
  await button.signOut();
  expect(asked).toBe(2);
});
