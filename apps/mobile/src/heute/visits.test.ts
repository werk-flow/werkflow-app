import { describe, expect, test } from 'bun:test';
import { createActivitySelection } from '@werkflow/domain/activity-selection';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import { CLOCKED_OUT, WORKING } from '@werkflow/domain/fixtures/clock-state';
import { ANNA } from '../session/fixtures';
import { todayOf } from '../store/fixtures';
import { callOf, routeUrl, visitState, visitTimes } from './visits';

const [visit] = todayOf(ANNA).assignments;
if (!visit) throw new Error('The day of the fixtures has no visit.');

describe('a visit’s times', () => {
  test('are Berlin’s, one window after the other, or the whole day', () => {
    expect(visitTimes(visit)).toBe('Ganztägig');
    const visits = [
      { startAt: '2026-12-23T06:30:00.000Z', endAt: '2026-12-23T11:00:00.000Z' },
      { startAt: '2026-12-23T12:00:00.000Z', endAt: '2026-12-23T13:15:00.000Z' },
    ];
    expect(visitTimes({ ...visit, visits })).toBe('07:30–12:00 Uhr, 13:00–14:15 Uhr');
  });
});

describe('a visit’s state', () => {
  const on = (change: Partial<LiveClockState>): LiveClockState => ({ ...WORKING, ...change });
  const work = createActivitySelection('work', visit.jobId);

  test('is what the clock runs on it, and none for another job', () => {
    expect(visitState(visit.jobId, on({ currentActivity: work }))).toBe('work');
    expect(
      visitState(visit.jobId, on({ currentActivity: createActivitySelection('travel', visit.jobId) })),
    ).toBe('travel');
    expect(visitState(visit.jobId, WORKING)).toBeNull();
    expect(visitState(visit.jobId, CLOCKED_OUT)).toBeNull();
    expect(visitState(visit.jobId, null)).toBeNull();
  });

  test('is a break while the work on it waits for its end', () => {
    const paused = on({ currentActivity: createActivitySelection('break'), resumeActivity: work });
    expect(visitState(visit.jobId, paused)).toBe('break');
    expect(visitState(visit.jobId, { ...paused, isClockedIn: false })).toBeNull();
  });

  test('stays a break when the server no longer names the interrupted job', () => {
    const currentActivity = createActivitySelection('break');
    const withheld = on({
      activeJobId: null,
      currentActivity,
      resumeActivity: createActivitySelection('work'),
    });
    expect(visitState(visit.jobId, { ...withheld, pausedJobId: visit.jobId })).toBe('break');
    expect(visitState(visit.jobId, withheld)).toBeNull();
  });
});

describe('the ways out of a visit', () => {
  test('a call goes to the contact on site first, else to the customer, and to nobody without a number', () => {
    expect(callOf(visit)).toBeNull();
    const both = {
      ...visit,
      customerName: 'Erika Beispiel',
      customerPhone: '0561 / 12 34-0',
      contactName: 'Toni Muster',
      contactPhone: '+49 (0)171 99',
    };
    expect(callOf(both)).toEqual({ name: 'Toni Muster', number: '+49 (0)171 99', url: 'tel:+4917199' });
    // The customer's number never stands under the contact's name.
    expect(callOf({ ...both, contactPhone: null })).toEqual({
      name: 'Erika Beispiel',
      number: '0561 / 12 34-0',
      url: 'tel:056112340',
    });
    expect(callOf({ ...both, contactPhone: 'unbekannt' })?.url).toBe('tel:056112340');
  });

  test('a country code drops the trunk prefix and a second number never becomes part of the call', () => {
    const customerPhone = '+49 (0) 89 123456';
    const contactPhone = '089 123456 / 0171 2345678';
    expect(callOf({ ...visit, contactPhone, customerPhone: null })).toBeNull();
    expect(callOf({ ...visit, contactPhone, customerPhone })).toEqual({
      name: visit.customerName,
      number: customerPhone,
      url: 'tel:+4989123456',
    });
  });

  test('a route leads each phone’s own maps to the address', () => {
    const address = 'Ahornweg 7 & 9, 34117 Kassel';
    expect(routeUrl('android', address)).toBe('geo:0,0?q=Ahornweg%207%20%26%209%2C%2034117%20Kassel');
    expect(routeUrl('ios', address)).toBe(
      'https://maps.apple.com/?daddr=Ahornweg%207%20%26%209%2C%2034117%20Kassel',
    );
  });
});
