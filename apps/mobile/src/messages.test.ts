import { expect, test } from 'bun:test';
import { leavingWords, TIME_KEPT, unsavedWords, unsentTimeNotice } from './messages';

test('the question about unsent time offers „Jetzt senden“ only where a send can help, and says when the rest goes out', () => {
  const words = (here: number, elsewhere: number, stopped = false, tried = false) =>
    leavingWords('signOut', { counts: { here, elsewhere }, stopped, outdated: false, tried });
  expect(words(1, 0).propose).toBe('Jetzt senden');
  expect(words(1, 0).message).toEndWith('Sie werden erst gesendet, wenn du dich hier wieder anmeldest.');
  expect(words(1, 0, false, true).message).toStartWith('Noch nicht alles ist übertragen.');
  expect(words(2, 0, true).propose).toBeNull();
  expect(words(0, 1).propose).toBeNull();
  expect(
    leavingWords('signOut', { counts: null, stopped: false, outdated: false, tried: false }).propose,
  ).toBe('Erneut versuchen');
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

test('an app that is too old offers neither „Jetzt senden“ nor the clock before a sign-out, and says what sends the rest', () => {
  const words = (here: number, elsewhere: number, stopped: boolean) =>
    leavingWords('signOut', { counts: { here, elsewhere }, stopped, outdated: true, tried: false });
  for (const { propose, message } of [words(1, 0, false), words(0, 1, false)]) {
    expect(propose).toBeNull();
    expect(message).toBe(
      'Auf diesem Gerät warten noch Zeiten, die das Büro nicht erreicht haben. Sie werden erst gesendet, wenn du dich hier wieder anmeldest. Aktualisiere vorher die App.',
    );
  }
  expect(words(2, 0, true)).toEqual({
    title: 'Noch nicht übertragen',
    message: 'Auf diesem Gerät liegen noch Zeiten, die nicht erfasst wurden.',
    propose: null,
  });
});

test('the sign-in promises that unsent time is sent only while the server answers this version of the app', () => {
  expect(unsentTimeNotice(false)).toContain('Melde dich an, damit sie gesendet werden.');
  expect(unsentTimeNotice(true)).toBe(TIME_KEPT);
});
