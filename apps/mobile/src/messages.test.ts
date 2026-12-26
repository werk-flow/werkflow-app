import { expect, test } from 'bun:test';
import type { LeavingQuestion } from '@/outbox/leaving';
import { leavingWords, STORE_UNREADABLE } from './messages';

test('the question about unsent time offers „Jetzt senden“ only where a send can help, and says when the rest goes out', () => {
  const words = (here: number, elsewhere: number, stopped = false, tried = false) =>
    leavingWords('signOut', { counts: { here, elsewhere }, stopped, tried });
  expect(words(1, 0).send).toBe('Jetzt senden');
  expect(words(1, 0).message).toEndWith('Sie werden erst gesendet, wenn du dich hier wieder anmeldest.');
  expect(words(1, 0, false, true).message).toBe(
    'Einige Zeiten haben das Büro noch nicht erreicht. Prüfe dein Netz und versuche es erneut. Sonst werden sie erst gesendet, wenn du dich hier wieder anmeldest.',
  );
  expect(words(2, 0, true).send).toBeNull();
  expect(words(0, 1).send).toBeNull();
  expect(leavingWords('signOut', { counts: null, stopped: false, tried: false }).send).toBe(
    'Erneut versuchen',
  );
});

test('the question says that something waits only when the phone counted it', () => {
  const title = (counts: LeavingQuestion['counts']) =>
    leavingWords('signOut', { counts, stopped: false, tried: false }).title;
  expect(title({ here: 1, elsewhere: 0 })).toBe('Noch nicht übertragen');
  expect(title('unreadable')).toBe('Vielleicht nicht alles übertragen');
  expect(title(null)).toBe('Vielleicht nicht alles übertragen');
});

test('the notice of a store nobody can read and the question before a sign-out say the same about unsent time', () => {
  const loss = 'Zeiten, die noch nicht übertragen sind, können verloren gehen.';
  const question = leavingWords('signOut', { counts: 'unreadable', stopped: false, tried: false });
  expect(STORE_UNREADABLE).toEndWith(loss);
  expect(question.message).toEndWith(loss);
  expect(question.send).toBeNull();
});
