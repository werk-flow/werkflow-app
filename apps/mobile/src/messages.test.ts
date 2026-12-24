import { expect, test } from 'bun:test';
import { leavingWords } from './messages';

test('the question about unsent time offers „Jetzt senden“ only where a send can help, and says when the rest goes out', () => {
  const words = (here: number, elsewhere: number, stopped = false, tried = false) =>
    leavingWords('signOut', { counts: { here, elsewhere }, stopped, tried });
  expect(words(1, 0).send).toBe('Jetzt senden');
  expect(words(1, 0).message).toEndWith('Sie werden erst gesendet, wenn du dich hier wieder anmeldest.');
  expect(words(1, 0, false, true).message).toStartWith('Noch nicht alles ist übertragen.');
  expect(words(2, 0, true).send).toBeNull();
  expect(words(0, 1).send).toBeNull();
  expect(leavingWords('signOut', { counts: null, stopped: false, tried: false }).send).toBe(
    'Erneut versuchen',
  );
});
