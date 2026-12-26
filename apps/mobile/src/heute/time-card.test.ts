import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { deriveClockActions } from '@werkflow/copy/clock-actions';
import { createActivitySelection } from '@werkflow/domain/activity-selection';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { CLOCKED_OUT, WORKING } from '@werkflow/domain/fixtures/clock-state';
import { endFailed } from '../heute-messages';
import { app, CONFIRMED, quiet, tooOld } from '../outbox/fixtures';
import { cardActions, cardFigure, endAfterQuestion } from './time-card';

const labels = (clock: LiveClockState): string[] => cardActions(clock).map(({ label }) => label);
const ON_BREAK: LiveClockState = {
  ...WORKING,
  status: 'on_break',
  isOnBreak: true,
  currentActivity: createActivitySelection('break'),
  resumeJobInfo: WORKING.activeJobInfo,
};

describe('the card’s actions', () => {
  test('are the likeliest step and the end while the clock runs, and the two starts before', () => {
    expect(labels(CLOCKED_OUT)).toEqual(['Arbeit starten', 'Fahrt starten']);
    expect(labels(WORKING)).toEqual(['Pause', 'Erfassung beenden']);
    expect(labels(ON_BREAK)).toEqual([
      'Weiter: Arbeit · Heizung tauschen · AUF-1 · Erika Beispiel',
      'Erfassung beenden',
    ]);
    expect(labels({ ...WORKING, currentActivity: createActivitySelection('travel') })[1]).toBe(
      'Erfassung beenden',
    );
  });

  test('offer no break where the organization deducts it by itself', () => {
    const automatic = {
      ...WORKING,
      breakPolicy: { ...WORKING.breakPolicy, breakMode: 'automatic' as const },
    };
    expect(labels(automatic)).toEqual(['Fahrt starten', 'Erfassung beenden']);
  });

  test('are always some of the sheet’s own, and none for a session only the web can settle', () => {
    for (const clock of [CLOCKED_OUT, WORKING, ON_BREAK])
      for (const action of cardActions(clock)) expect(deriveClockActions(clock)).toContainEqual(action);
    expect(cardActions({ ...WORKING, recoveryReason: 'unusually_long' })).toEqual([]);
    expect(cardActions({ ...WORKING, legacyOpen: true })).toEqual([]);
  });
});

describe('the card’s figure', () => {
  test('is today’s total in hours, minutes and seconds, and is read out without the seconds', () => {
    const clock = { ...WORKING, todayMinutes: 90, statusStartedAt: '2026-11-11T08:00:00.000Z' };
    expect(cardFigure(clock, new Date('2026-11-11T09:54:10.900Z'))).toEqual({
      time: '03:24',
      seconds: ':10',
      spoken: '3 Std. 24 Min.',
    });
    expect(cardFigure(CLOCKED_OUT, new Date('2026-11-11T09:00:00.000Z'))).toEqual({
      time: '00:00',
      seconds: ':00',
      spoken: '0 Min.',
    });
  });
});

describe('an end the person confirmed in a dialog', () => {
  beforeEach(() => void setSystemTime(CONFIRMED));
  afterEach(() => void setSystemTime());

  async function signedIn() {
    const phone = app();
    phone.server.reply = () => 'cut';
    await phone.signIn('anna');
    await quiet();
    return phone;
  }

  test('ends what runs, and what already ended elsewhere counts as done', async () => {
    const phone = await signedIn();
    expect(await endAfterQuestion(phone.clock)).toBe('ended');
    expect(phone.clock.state().shown.state?.isClockedIn).toBe(false);
    expect(await endAfterQuestion(phone.clock)).toBe('ended');
    expect(await phone.operationsOf()).toHaveLength(1);
  });

  test('says so when the clock takes no tap any more, and leaves an unsaved one to its own banner', async () => {
    const phone = await signedIn();
    phone.phone.database.phone.meddle = (sql) => {
      if (sql.includes('INSERT INTO time_events')) throw new Error('disk I/O error');
    };
    expect(await endAfterQuestion(phone.clock)).toBe('unsaved');
    // The clock waits for that tap now, so it refuses a second one.
    phone.phone.database.phone.meddle = () => undefined;
    expect(await phone.clock.saveAgain()).toBe(true);
    const refusing = { state: phone.clock.state, act: async () => false };
    expect(phone.clock.state().shown.state?.isClockedIn).toBe(false);
    await phone.clock.act(createActivitySelection('work'));
    expect(await endAfterQuestion(refusing)).toBe('refused');
    expect(endFailed(phone.session.isOutdated())).toEqual({
      title: 'Erfassung beenden',
      message: 'Die Erfassung konnte nicht beendet werden. Bitte versuche es erneut.',
    });
  });

  test('ends nothing and stores nothing once the app is too old, and says so', async () => {
    const phone = await signedIn();
    phone.server.me = tooOld;
    await phone.client.checkAccess();
    expect(await endAfterQuestion(phone.clock)).toBe('refused');
    expect(endFailed(phone.session.isOutdated())).toEqual({
      title: 'Erfassung beenden',
      message:
        'Die Erfassung konnte nicht beendet werden. Aktualisiere zuerst die App und beende dann die Erfassung.',
    });
    expect(await phone.operationsOf()).toEqual([]);
    expect(phone.server.sent).toEqual([]);
  });
});
