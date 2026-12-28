import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { useConfirmationClick, type ConfirmationClick } from '@/components/shared/use-confirmation-click';

function confirmation() {
  const guards: ConfirmationClick[] = [];
  function Probe() {
    guards.push(useConfirmationClick());
    return null;
  }
  renderToStaticMarkup(<Probe />);
  const [guard] = guards;
  if (!guard) throw new Error('The confirmation did not mount');
  return guard(true, 'refreshed');
}

// A disabled button need not receive pointerdown while the first request is pending.
test.each([
  { name: 'a pointer click needs a press on the refreshed preview', detail: 1, blocked: true },
  { name: 'keyboard confirmation needs no pointer press', detail: 0, blocked: false },
])('$name', ({ detail, blocked }) => {
  const click = Object.assign(new Event('click', { cancelable: true }), { detail });
  confirmation().onClickCapture(click);
  expect(click.defaultPrevented).toBe(blocked);
});
