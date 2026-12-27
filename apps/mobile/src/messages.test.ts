import { expect, test } from 'bun:test';
import type { LeavingQuestion } from '@/outbox/leaving';
import { leavingWords, STORE_UNREADABLE, unsavedWords } from './messages';

test('the question about unsent time offers „Jetzt senden“ only where a send can help, and says when the rest goes out', () => {
  const words = (here: number, elsewhere: number, stopped = false, tried = false) =>
    leavingWords('signOut', { counts: { here, elsewhere }, stopped, tried });
  expect(words(1, 0).propose).toBe('Jetzt senden');
  expect(words(1, 0).message).toEndWith('Sie werden erst gesendet, wenn du dich hier wieder anmeldest.');
  expect(words(1, 0, false, true).message).toBe(
    'Einige Zeiten haben das Büro noch nicht erreicht. Prüfe dein Netz und versuche es erneut. Sonst werden sie erst gesendet, wenn du dich hier wieder anmeldest.',
  );
  expect(words(2, 0, true).propose).toBeNull();
  expect(words(0, 1).propose).toBeNull();
  expect(leavingWords('signOut', { counts: null, stopped: false, tried: false }).propose).toBe(
    'Erneut versuchen',
  );
});

test('the question names the time of another organization, whatever else it says', () => {
  const words = (elsewhere: number, stopped: boolean, tried: boolean) =>
    leavingWords('handOver', { counts: { here: 1, elsewhere }, stopped, tried }).message;
  for (const [stopped, tried] of [
    [false, false],
    [false, true],
    [true, false],
  ] as const) {
    expect(words(1, stopped, tried)).toBe(
      `${words(0, stopped, tried)} Auch für eine andere Organisation warten noch Zeiten. Wechsle dorthin, um sie zu senden.`,
    );
    expect(words(0, stopped, tried)).not.toContain('andere Organisation');
  }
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
  expect(question.propose).toBeNull();
});

test('a tap the phone did not store is lost with its person, and the question says how to save it', () => {
  expect(unsavedWords('signOut', { canSave: true })).toEqual({
    title: 'Noch nicht gespeichert',
    message:
      'Eine Zeit ist noch nicht auf diesem Gerät gespeichert. Sie geht verloren, wenn du dich jetzt abmeldest.',
    propose: 'Erneut versuchen',
  });
  const wrongClock = unsavedWords('changeOrganization', { canSave: false });
  expect(wrongClock.message).toEndWith('stelle zuerst die Uhr deines Geräts auf automatisch.');
  expect(wrongClock.propose).toBeNull();
});
