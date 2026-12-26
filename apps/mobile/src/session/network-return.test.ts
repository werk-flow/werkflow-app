import { expect, test } from 'bun:test';
import { onNetworkReturn } from './network-return';

test('a network counts at the first report and each time it comes back, not a repetition or one without internet', () => {
  let returns = 0;
  const report = onNetworkReturn(() => (returns += 1));
  // An Android phone that started without a network reports nothing until it has one.
  report({ isConnected: true, isInternetReachable: true });
  report({ isConnected: true, isInternetReachable: true });
  expect(returns).toBe(1);
  report({ isConnected: false, isInternetReachable: false });
  report({ isConnected: true, isInternetReachable: false });
  expect(returns).toBe(1);
  report({ isConnected: true, isInternetReachable: true });
  expect(returns).toBe(2);
  report({});
  report({ isConnected: true });
  expect(returns).toBe(3);
});
