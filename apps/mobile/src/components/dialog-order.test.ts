import { expect, test } from 'bun:test';
import { leavingButtons } from './dialog-order';

test('Android offers „Jetzt senden“ before the button that leaves unsent time behind', () => {
  const three = { cancel: 'Abbrechen', propose: 'Jetzt senden', leave: 'Trotzdem abmelden' };
  // React Native takes the positive, the negative and the neutral button from the end of the list, and Android
  // stacks them in that order (Libraries/Alert/Alert.js).
  expect(leavingButtons('android', three).toReversed()).toEqual([three.propose, three.leave, three.cancel]);
  expect(leavingButtons('ios', three)).toEqual([three.cancel, three.propose, three.leave]);
  for (const os of ['android', 'ios'])
    expect(leavingButtons(os, { ...three, propose: null })).toEqual([three.cancel, three.leave]);
});
