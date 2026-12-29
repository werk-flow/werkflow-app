import { expect, mock, test } from 'bun:test';
import { act, createElement } from 'react';
import { tap, textHost } from './fixtures';

const { Button } = await import('./ui/button');
const { forWorker, returnToWorker, useCustomerView, useInterruptedReview } = await import(
  './worker-feedback'
);

for (const interrupted of [false, true])
  test(
    interrupted
      ? 'an interrupted review hides pending work and drops the old session’s callbacks'
      : 'late worker actions wait for a normal hand-back',
    () => {
      const host = textHost();
      const show = mock();
      let open = true;
      const current = () => open;
      function Review() {
        useCustomerView(current);
        return 'preview';
      }
      function Frame({ review }: { review: boolean }) {
        if (useInterruptedReview())
          return createElement(Button, { label: 'return phone', onPress: returnToWorker });
        if (!open) return 'version notice';
        return review ? createElement(Review) : 'worker page';
      }
      const draw = (review: boolean) => act(() => host.root.render(createElement(Frame, { review })));
      try {
        draw(true);
        forWorker(show);
        expect(show).not.toHaveBeenCalled();
        open = !interrupted;
        draw(false);
        if (interrupted) {
          expect(host.text()).toBe('return phone');
          forWorker(show);
          act(() => tap('return phone'));
          expect(host.text()).toBe('version notice');
          expect(show).not.toHaveBeenCalled();
        } else {
          expect(host.text()).toBe('worker page');
          expect(show).toHaveBeenCalledTimes(1);
        }
      } finally {
        host.close();
      }
    },
  );
