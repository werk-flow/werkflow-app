import { expect, test } from 'bun:test';
import type { LeavingQuestion } from '@/outbox/leaving';
import { TAP_NOT_SAVED } from './clock-messages';
import {
  leavingWords,
  NEW_STORE_QUESTION,
  STORE_UNREADABLE,
  tapNotSaved,
  unsavedWords,
  unsentWorkNotice,
} from './messages';

const otherTimes = 'Für mindestens eine andere Organisation warten noch Zeiten.';
const switchToClock = 'Wechsle in die jeweilige Organisation und öffne dort die Uhr.';

test('the question about unsent time offers „Jetzt senden“ only where a send can help, and says when the rest goes out', () => {
  const words = (here: number, elsewhere: number, stopped = false, tried = false) =>
    leavingWords('signOut', { counts: { here, elsewhere }, stopped, outdated: false, tried });
  expect(words(1, 0).propose).toBe('Jetzt senden');
  expect(words(1, 0).message).toEndWith('Sie werden erst gesendet, wenn du dich hier wieder anmeldest.');
  expect(words(1, 0, false, true).message).toBe(
    'Einige Zeiten haben das Büro noch nicht erreicht. Prüfe dein Netz und versuche es erneut. Sonst werden sie erst gesendet, wenn du dich hier wieder anmeldest.',
  );
  expect(words(2, 0, true).propose).toBeNull();
  expect(words(0, 1).propose).toBeNull();
  expect(
    leavingWords('signOut', { counts: null, stopped: false, outdated: false, tried: false }).propose,
  ).toBe('Erneut versuchen');
});

test('a person in several organizations learns where to settle stopped time after signing in again', () => {
  for (const way of ['signOut', 'handOver'] as const)
    for (const outdated of [false, true]) {
      const { message, propose } = leavingWords(
        way,
        { counts: { here: 1, elsewhere: 0 }, stopped: true, outdated, tried: false },
        true,
      );
      expect(message).toContain('nach der nächsten Anmeldung wieder diese Organisation');
      expect(message).toContain('öffne die Uhr');
      expect(message).not.toContain('gesendet');
      if (outdated) expect(message).toContain('Aktualisiere zuerst die App');
      const mixed = leavingWords(
        way,
        { counts: { here: 1, elsewhere: 2 }, stopped: true, outdated, tried: false },
        true,
      );
      expect(mixed.message).toBe(`${message} ${otherTimes} ${switchToClock}`);
      expect(mixed.propose).toBeNull();
      expect(propose).toBeNull();
    }
});

test('the question names the time of another organization, whatever else it says', () => {
  const words = (elsewhere: number, stopped: boolean, tried: boolean) =>
    leavingWords('handOver', { counts: { here: 1, elsewhere }, stopped, outdated: false, tried }).message;
  for (const [stopped, tried] of [
    [false, false],
    [false, true],
    [true, false],
  ] as const) {
    expect(words(1, stopped, tried)).toBe(`${words(0, stopped, tried)} ${otherTimes} ${switchToClock}`);
    expect(words(0, stopped, tried)).not.toContain('andere Organisation');
  }
});

test('the question says that something waits only when the phone counted it', () => {
  const title = (counts: LeavingQuestion['counts']) =>
    leavingWords('signOut', { counts, stopped: false, outdated: false, tried: false }).title;
  expect(title({ here: 1, elsewhere: 0 })).toBe('Noch nicht übertragen');
  expect(title('unreadable')).toBe('Vielleicht nicht alles übertragen');
  expect(title(null)).toBe('Vielleicht nicht alles übertragen');
});

test('an unreadable store names every kind of work at sign-out, handover and deletion', () => {
  const work =
    'Zeiten, Arbeitsnachweise, Fotos, Kundenentscheidungen und Unterschriften, Materialbuchungen und Meldungen zu Einsätzen';
  const loss = `${work}, die noch nicht übertragen sind, können verloren gehen.`;
  expect(STORE_UNREADABLE).toEndWith(loss);
  expect(NEW_STORE_QUESTION.message).toContain(`${work} gehen verloren`);
  for (const way of ['signOut', 'handOver'] as const) {
    const question = leavingWords(way, {
      counts: 'unreadable',
      stopped: false,
      outdated: false,
      tried: false,
    });
    expect(question.message).toEndWith(loss);
    expect(question.propose).toBeNull();
  }
});

test('a tap the phone did not store is lost with its person, and the question says how to save it', () => {
  expect(unsavedWords('signOut', { canSave: true })).toEqual({
    title: 'Noch nicht gespeichert',
    message:
      'Eine Zeit ist noch nicht auf diesem Gerät gespeichert. Sie geht verloren, wenn du dich jetzt abmeldest.',
    propose: 'Erneut versuchen',
  });
  expect(unsavedWords('handOver', { canSave: true, organization: 'Haustechnik Muster' }).title).toBe(
    'Noch nicht gespeichert · Haustechnik Muster',
  );
  const wrongClock = unsavedWords('changeOrganization', { canSave: false });
  expect(wrongClock.message).toEndWith('stelle zuerst die Uhr deines Geräts auf automatisch.');
  expect(wrongClock.propose).toBeNull();
});

test('an app that is too old offers neither „Jetzt senden“ nor the clock before a sign-out, and says what sends the rest', () => {
  const words = (here: number, elsewhere: number, stopped: boolean) =>
    leavingWords('signOut', { counts: { here, elsewhere }, stopped, outdated: true, tried: false });
  const waiting =
    'Auf diesem Gerät warten noch Zeiten, die das Büro nicht erreicht haben. Sie werden erst gesendet, wenn du dich hier wieder anmeldest.';
  const stopped = 'Auf diesem Gerät liegen noch Zeiten, die nicht erfasst wurden.';
  const updateThenChange = `Aktualisiere zuerst die App. ${switchToClock}`;
  for (const [asked, message] of [
    [words(1, 0, false), `${waiting} Aktualisiere vorher die App.`],
    [words(1, 1, false), `${waiting} ${otherTimes} ${updateThenChange}`],
    [words(0, 1, false), `${otherTimes} ${updateThenChange}`],
    [words(2, 0, true), stopped],
    [
      words(2, 1, true),
      `${stopped} ${otherTimes} Aktualisiere zuerst die App. Öffne dann hier die Uhr und kläre die nicht erfassten Zeiten. ${switchToClock}`,
    ],
  ] as const)
    expect(asked).toEqual({ title: 'Noch nicht übertragen', message, propose: null });
});

test('an app that is too old says how to save a tap while the phone’s clock is wrong', () => {
  expect(tapNotSaved(null)).toBe(TAP_NOT_SAVED);
  expect(tapNotSaved('unproven')).toBe(TAP_NOT_SAVED);
  expect(tapNotSaved('refused')).toBe(
    'Deine Zeit ist noch nicht gespeichert. Stelle die Uhr deines Geräts auf automatisch. Tippe dann auf „Erneut versuchen“. Die ursprüngliche Uhrzeit bleibt erhalten.',
  );
});

test('the sign-in promises that unsent time is sent only while the server answers this version of the app', () => {
  expect(unsentWorkNotice(['time'], false)).toContain('Melde dich an, damit sie gesendet werden.');
  expect(unsentWorkNotice(['time'], true)).toBe(
    'Auf diesem Gerät liegen noch nicht gesendete Zeiten. Sie bleiben auch nach dem Update gespeichert.',
  );
});
