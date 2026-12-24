import { expect, test } from 'bun:test';
import { dialogOrder } from './dialog-order';

test('the proposed step stands above leaving on both phones', () => {
  const buttons = { cancel: 'cancel', proposed: 'end', leave: 'leave' };
  // Read from the top: the iPhone stacks as listed with cancel last, Android from the last one up.
  expect(dialogOrder('ios', buttons).filter((button) => button !== 'cancel')).toEqual(['end', 'leave']);
  expect(dialogOrder('android', buttons).toReversed()).toEqual(['end', 'leave', 'cancel']);
  for (const os of ['ios', 'android'])
    expect(dialogOrder(os, { ...buttons, proposed: null })).toEqual(['cancel', 'leave']);
});
