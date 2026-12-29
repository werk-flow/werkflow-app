import { expect, test } from 'bun:test';
import { RETURN_TO_SETTLE } from './clock-messages';
import { leavingWords, NEW_STORE_QUESTION, unsentWorkNotice } from './messages';
import type { UnsentCount, WorkKind } from './outbox/unsent-work';

const waits = (kind: WorkKind, here: number, sendable = here, elsewhere = 0): UnsentCount => ({
  kind,
  here,
  elsewhere,
  sendable,
});
const away = (kind: WorkKind): UnsentCount => waits(kind, 0, 0, 1);
const words = (work: UnsentCount[], state: { outdated?: boolean; tried?: boolean } = {}) => {
  const time = work.find((row) => row.kind === 'time');
  return leavingWords('signOut', {
    counts: time ?? { here: 0, elsewhere: 0 },
    stopped: time?.sendable === 0,
    work: work.filter((row) => row.kind !== 'time'),
    outdated: false,
    tried: false,
    ...state,
  });
};
const lost = (kind: WorkKind): UnsentCount => ({ ...waits(kind, 0), lostAccess: 1 });
const office = (what: string) =>
  `Für eine oder mehrere Organisationen, auf die du keinen Zugriff mehr hast, warten noch ${what}. Kläre sie mit dem jeweiligen Büro.`;
const LATER = 'Sie werden erst gesendet, wenn du dich hier wieder anmeldest.';
const STAY =
  'Sie bleiben auf diesem Gerät gespeichert und werden nicht gesendet, solange du abgemeldet bist.';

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
    'Für mindestens eine andere Organisation warten noch Zeiten, Arbeitsnachweise und Fotos. Wechsle zum Senden in die jeweilige Organisation.',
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
  expect(words([waits('material', 1, 0, 1)]).message).toContain(
    'Für mindestens eine andere Organisation warten noch Materialbuchungen.',
  );
  // Stopped time cannot be sent, the bookings beside it can.
  const beside = words([waits('time', 1, 0), waits('material', 1)]);
  expect(beside.message).toBe(
    `Auf diesem Gerät warten noch Zeiten und Materialbuchungen, die das Büro nicht erreicht haben. ${STAY} Öffne die Uhr, um die Zeiten zu klären.`,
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

test('the sign-in names every kind that waits, and promises a send only while the server answers this version of the app', () => {
  expect(unsentWorkNotice(['time'], false)).toBe(
    'Auf diesem Gerät liegen noch nicht gesendete Zeiten. Melde dich an, damit sie gesendet werden.',
  );
  expect(
    unsentWorkNotice(['time', 'reports', 'photos', 'decisions', 'material', 'outcomes'], false),
  ).toContain(
    'noch nicht gesendete Zeiten, Arbeitsnachweise, Fotos, Kundenentscheidungen und Unterschriften, Materialbuchungen und Meldungen zu Einsätzen.',
  );
  expect(unsentWorkNotice(['time'], true)).toBe(
    'Auf diesem Gerät liegen noch nicht gesendete Zeiten. Sie bleiben auch nach dem Update gespeichert.',
  );
});

test('a new store costs every kind of work', () => {
  expect(NEW_STORE_QUESTION.message).toStartWith(
    'Noch nicht übertragene Zeiten, Arbeitsnachweise, Fotos, Kundenentscheidungen und Unterschriften, Materialbuchungen und Meldungen zu Einsätzen gehen verloren,',
  );
});

test('a stopped clock here never hides reports waiting in another organization', () => {
  const question = words([waits('time', 1, 0), away('reports')]);
  expect(question.message).toContain('Arbeitsnachweise');
  expect(question.message).toContain('Uhr');
  expect(question.propose).toBeNull();
});

test('a failed send names what still waits before handover', () => {
  const retry = leavingWords('handOver', {
    counts: { here: 0, elsewhere: 0 },
    stopped: false,
    outdated: false,
    tried: true,
    work: [waits('reports', 1), waits('photos', 1, 0)],
  });
  expect(retry.message).toContain('Arbeitsnachweise und Fotos');
  expect(retry.propose).toBe('Jetzt senden');
});

test('beside other work, time names the way back to this organization and the one without access', () => {
  const question = {
    counts: { here: 1, elsewhere: 0, lostAccess: 1 },
    stopped: true,
    outdated: false,
    tried: false,
    work: [waits('reports', 1, 0)],
  };
  const { message } = leavingWords('signOut', question, true);
  expect(message).toContain('warten noch Zeiten und Arbeitsnachweise');
  expect(message).toEndWith(`${RETURN_TO_SETTLE} ${office('Zeiten')}`);
  expect(
    leavingWords('changeOrganization', { ...question, counts: { here: 1, elsewhere: 0 } }, true).message,
  ).toEndWith('Öffne die Uhr, um die Zeiten zu klären.');
});

for (const state of [{}, { outdated: true }, { tried: true }]) {
  test(`only the office can help with work in a lost organization (${JSON.stringify(state)})`, () => {
    const work = [lost('reports'), lost('photos'), lost('decisions'), lost('material'), lost('outcomes')];
    const what =
      'Arbeitsnachweise, Fotos, Kundenentscheidungen und Unterschriften, Materialbuchungen und Meldungen zu Einsätzen';
    expect(words(work, state)).toMatchObject({ message: office(what), propose: null });
    expect(words([lost('time'), ...work], state)).toMatchObject({
      message: office(`Zeiten, ${what}`),
      propose: null,
    });
  });

  test(`lost work leaves the next step for reachable work intact (${JSON.stringify(state)})`, () => {
    for (const reachable of [
      [waits('reports', 1)],
      [away('material')],
      [waits('time', 1, 0)],
      [away('time')],
      [waits('time', 1), away('reports')],
      [waits('reports', 1, 1, 1)],
    ]) {
      const expected = words(reachable, state);
      expect(words([...reachable, lost('photos')], state)).toEqual({
        ...expected,
        message: `${expected.message} ${office('Fotos')}`,
      });
    }
  });
}

test('the same kind can wait in all three places before handover', () => {
  const { message, propose } = leavingWords('handOver', {
    counts: { here: 0, elsewhere: 0 },
    work: [{ ...waits('reports', 1, 1, 1), lostAccess: 1 }],
    stopped: false,
    outdated: false,
    tried: true,
  });
  expect(message).toContain('Prüfe dein Netz');
  expect(message).toContain('Arbeitsnachweise, die das Büro nicht erreicht haben');
  expect(message).toEndWith(
    `Für mindestens eine andere Organisation warten noch Arbeitsnachweise. ${office('Arbeitsnachweise')}`,
  );
  expect(propose).toBe('Jetzt senden');
});

test('an update only helps work the person can still reach', () => {
  expect(words([away('reports'), lost('photos')], { outdated: true })).toMatchObject({
    message: `Für mindestens eine andere Organisation warten noch Arbeitsnachweise. Aktualisiere zuerst die App. ${office('Fotos')}`,
    propose: null,
  });
});

test('a stopped booking here does not hide bookings elsewhere or without access', () => {
  const { message, propose } = words([{ ...waits('material', 1, 0, 1), lostAccess: 1 }]);
  expect(message).toContain('Für mindestens eine andere Organisation warten noch Materialbuchungen.');
  expect(message).toEndWith(
    `Öffne den Einsatz, um die Materialbuchungen zu klären. ${office('Materialbuchungen')}`,
  );
  expect(propose).toBeNull();
});
