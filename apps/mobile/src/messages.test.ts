import { expect, test } from 'bun:test';
import { leavingWords, NEW_STORE_QUESTION, unsavedWords, unsentWorkNotice } from './messages';
import type { UnsentCount, WorkKind } from './outbox/unsent-work';

const waits = (kind: WorkKind, here: number, sendable = here, elsewhere = 0): UnsentCount => ({
  kind,
  here,
  elsewhere,
  sendable,
});
const away = (kind: WorkKind): UnsentCount => waits(kind, 0, 0, 1);
const words = (work: readonly UnsentCount[] | null, state: { outdated?: boolean; tried?: boolean } = {}) =>
  leavingWords('signOut', { work, outdated: false, tried: false, ...state });
const LATER = 'Sie werden erst gesendet, wenn du dich hier wieder anmeldest.';
const STAY =
  'Sie bleiben auf diesem Gerät gespeichert und werden nicht gesendet, solange du abgemeldet bist.';

test('the question about unsent time offers „Jetzt senden“ only where a send can help, and says when the rest goes out', () => {
  expect(words([waits('time', 1)])).toEqual({
    title: 'Noch nicht übertragen',
    message: `Auf diesem Gerät warten noch Zeiten, die das Büro nicht erreicht haben. ${LATER}`,
    propose: 'Jetzt senden',
  });
  expect(words([waits('time', 1)], { tried: true }).message).toStartWith('Noch nicht alles ist übertragen.');
  expect(words([waits('time', 2, 0)])).toMatchObject({
    message:
      'Auf diesem Gerät liegen noch Zeiten, die nicht erfasst wurden. Öffne die Uhr, um sie zu klären.',
    propose: null,
  });
  expect(words([away('time')])).toMatchObject({
    message:
      'Auf diesem Gerät warten noch Zeiten für eine andere Organisation. Wechsle dorthin, um sie zu senden.',
    propose: null,
  });
  expect(words(null).propose).toBe('Erneut versuchen');
});

test('the question names every kind that waits, and offers „Jetzt senden“ only where something can go', () => {
  expect(words([waits('time', 1), waits('reports', 1), waits('photos', 2, 0)])).toEqual({
    title: 'Noch nicht übertragen',
    message: `Auf diesem Gerät warten noch Zeiten, Arbeitsnachweise und Fotos, die das Büro nicht erreicht haben. ${STAY}`,
    propose: 'Jetzt senden',
  });
  // Only its person's save lets a draft go.
  expect(words([waits('reports', 1, 0)])).toMatchObject({
    message: `Auf diesem Gerät warten noch Arbeitsnachweise, die das Büro nicht erreicht haben. ${STAY}`,
    propose: null,
  });
  expect(words([waits('time', 1), waits('reports', 1)], { outdated: true }).propose).toBeNull();
  const stopped = words([waits('time', 1, 0), waits('reports', 1, 0)]);
  expect(stopped.message).toEndWith(`${STAY} Öffne die Uhr, um die Zeiten zu klären.`);
  expect(stopped.propose).toBeNull();
  expect(words([waits('reports', 1)], { tried: true }).message).toStartWith('Noch nicht alles');
  expect(words([away('time'), away('reports'), away('photos')]).message).toBe(
    'Auf diesem Gerät warten noch Zeiten, Arbeitsnachweise und Fotos für eine andere Organisation. Wechsle dorthin, um sie zu senden.',
  );
  // What waits elsewhere is not named beside what waits here.
  expect(words([waits('time', 1), away('reports')]).message).toStartWith(
    'Auf diesem Gerät warten noch Zeiten, die',
  );
});

test('bookings of material go by themselves later, and lead to their Einsatz once a send cannot help', () => {
  expect(words([waits('material', 1)])).toEqual({
    title: 'Noch nicht übertragen',
    message: `Auf diesem Gerät warten noch Materialbuchungen, die das Büro nicht erreicht haben. ${LATER}`,
    propose: 'Jetzt senden',
  });
  expect(words([waits('material', 1, 0)])).toMatchObject({
    message:
      'Auf diesem Gerät liegen noch Materialbuchungen, die nicht übertragen wurden. Öffne den Einsatz, um sie zu klären.',
    propose: null,
  });
  // Stopped time cannot be sent, the bookings beside it can.
  const beside = words([waits('time', 1, 0), waits('material', 1)]);
  expect(beside.message).toBe(
    `Auf diesem Gerät warten noch Zeiten und Materialbuchungen, die das Büro nicht erreicht haben. ${LATER} Öffne die Uhr, um die Zeiten zu klären.`,
  );
  expect(beside.propose).toBe('Jetzt senden');
});

test('the report of a visit stays while its person is away, and is not sent behind time that stopped', () => {
  expect(words([waits('outcomes', 1)])).toMatchObject({
    message: `Auf diesem Gerät warten noch Meldungen zu Einsätzen, die das Büro nicht erreicht haben. ${STAY}`,
    propose: 'Jetzt senden',
  });
  expect(words([waits('time', 1, 0), waits('outcomes', 1, 0)])).toMatchObject({
    message: `Auf diesem Gerät warten noch Zeiten und Meldungen zu Einsätzen, die das Büro nicht erreicht haben. ${STAY} Öffne die Uhr, um die Zeiten zu klären.`,
    propose: null,
  });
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
  const old = (count: UnsentCount) => words([count], { outdated: true });
  for (const { propose, message } of [old(waits('time', 1)), old(away('time'))]) {
    expect(propose).toBeNull();
    expect(message).toBe(
      'Auf diesem Gerät warten noch Zeiten, die das Büro nicht erreicht haben. Sie werden erst gesendet, wenn du dich hier wieder anmeldest. Aktualisiere vorher die App.',
    );
  }
  expect(old(waits('time', 2, 0))).toEqual({
    title: 'Noch nicht übertragen',
    message: 'Auf diesem Gerät liegen noch Zeiten, die nicht erfasst wurden.',
    propose: null,
  });
});

test('the sign-in names every kind that waits, and promises a send only while the server answers this version of the app', () => {
  expect(unsentWorkNotice(['time'], false)).toBe(
    'Auf diesem Gerät liegen noch nicht gesendete Zeiten. Melde dich an, damit sie gesendet werden.',
  );
  expect(unsentWorkNotice(['time', 'reports', 'photos', 'material', 'outcomes'], false)).toContain(
    'noch nicht gesendete Zeiten, Arbeitsnachweise, Fotos, Materialbuchungen und Meldungen zu Einsätzen.',
  );
  expect(unsentWorkNotice(['time'], true)).toBe(
    'Auf diesem Gerät liegen noch nicht gesendete Zeiten. Sie bleiben auch nach dem Update gespeichert.',
  );
});

test('a new store costs every kind of work', () => {
  expect(NEW_STORE_QUESTION.message).toStartWith(
    'Noch nicht übertragene Zeiten, Arbeitsnachweise, Fotos, Materialbuchungen und Meldungen zu Einsätzen gehen verloren,',
  );
});
