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

test('a pointer click with no press on the enabled preview cannot accept its value', () => {
  // A disabled button need not receive pointerdown while the first request is pending.
  const button = confirmation();
  const click = Object.assign(new Event('click', { cancelable: true }), { detail: 1 });
  button.onClickCapture(click);
  expect(click.defaultPrevented).toBe(true);
});

test('keyboard confirmation needs no pointer press', () => {
  const button = confirmation();
  const click = Object.assign(new Event('click', { cancelable: true }), { detail: 0 });
  button.onClickCapture(click);
  expect(click.defaultPrevented).toBe(false);
});
