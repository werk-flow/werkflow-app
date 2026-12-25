import { expect, test } from 'bun:test';
import { onNetworkReturn } from './network-return';

test('only a network that comes back counts, not its start, a repetition or one without internet', () => {
  let returns = 0;
  const report = onNetworkReturn(() => (returns += 1));
  report({ isConnected: true, isInternetReachable: true });
  report({ isConnected: false, isInternetReachable: false });
  report({ isConnected: true, isInternetReachable: false });
  expect(returns).toBe(0);
  report({ isConnected: true, isInternetReachable: true });
  report({ isConnected: true, isInternetReachable: true });
  expect(returns).toBe(1);
  report({});
  report({ isConnected: true });
  expect(returns).toBe(2);
});
