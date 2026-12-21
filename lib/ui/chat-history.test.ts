import { describe, expect, test } from 'bun:test';

import { chatBegan, groupChats } from './chat-history';

/** The group and the time label of one chat last active at `updatedAt`, seen at `now`. */
function chatDay(updatedAt: string, now: Date): { group: string; label: string } | undefined {
  const [first] = groupChats([{ updatedAt }], now);
  const [member] = first?.chats ?? [];
  return first && member && { group: first.group, label: member.label };
}

// Wednesday, 16 December 2026, 10:00 in Berlin (UTC+1).
const WEDNESDAY = new Date('2026-12-16T09:00:00Z');

describe('a chat in the chat list, by the Berlin calendar', () => {
  test('today shows its time, in Berlin', () => {
    expect(chatDay('2026-12-16T08:41:00Z', WEDNESDAY)).toEqual({ group: 'heute', label: '09:41' });
  });

  test('a chat after midnight in Berlin but before it in UTC is today', () => {
    expect(chatDay('2026-12-15T23:30:00Z', WEDNESDAY)).toEqual({ group: 'heute', label: '00:30' });
  });

  test('yesterday reads Gestern, earlier days of this week their weekday', () => {
    expect(chatDay('2026-12-15T12:00:00Z', WEDNESDAY)).toEqual({ group: 'woche', label: 'Gestern' });
    expect(chatDay('2026-12-14T07:00:00Z', WEDNESDAY)).toEqual({ group: 'woche', label: 'Mo' });
  });

  test('before Monday is older and shows its date', () => {
    expect(chatDay('2026-12-13T12:00:00Z', WEDNESDAY)).toEqual({ group: 'aelter', label: '13.12.' });
    expect(chatDay('2026-01-02T12:00:00Z', WEDNESDAY)).toEqual({ group: 'aelter', label: '02.01.' });
  });

  test('a date of an earlier year carries its year', () => {
    expect(chatDay('2025-11-27T12:00:00Z', WEDNESDAY)).toEqual({ group: 'aelter', label: '27.11.25' });
  });

  test('on a Monday, yesterday is Gestern among the older chats', () => {
    const monday = new Date('2026-12-14T09:00:00Z');
    expect(chatDay('2026-12-13T12:00:00Z', monday)).toEqual({ group: 'aelter', label: 'Gestern' });
  });

  test('a clock a little ahead still counts as today', () => {
    expect(chatDay('2026-12-16T09:02:00Z', WEDNESDAY)).toEqual({ group: 'heute', label: '10:02' });
  });

  test('the spring clock change keeps the Berlin day and wall time', () => {
    // Sunday, 29 March 2026: 02:00 CET becomes 03:00 CEST at 01:00 UTC.
    const sunday = new Date('2026-03-29T10:00:00Z');
    expect(chatDay('2026-03-28T23:30:00Z', sunday)).toEqual({ group: 'heute', label: '00:30' });
    expect(chatDay('2026-03-29T00:30:00Z', sunday)).toEqual({ group: 'heute', label: '01:30' });
    expect(chatDay('2026-03-29T01:30:00Z', sunday)).toEqual({ group: 'heute', label: '03:30' });
    expect(chatDay('2026-03-28T22:30:00Z', sunday)).toEqual({ group: 'woche', label: 'Gestern' });
  });

  test('the autumn clock change keeps the Berlin day and wall time', () => {
    // Sunday, 25 October 2026: 03:00 CEST becomes 02:00 CET at 01:00 UTC.
    const sunday = new Date('2026-10-25T12:00:00Z');
    expect(chatDay('2026-10-24T22:30:00Z', sunday)).toEqual({ group: 'heute', label: '00:30' });
    expect(chatDay('2026-10-25T00:30:00Z', sunday)).toEqual({ group: 'heute', label: '02:30' });
    expect(chatDay('2026-10-25T01:30:00Z', sunday)).toEqual({ group: 'heute', label: '02:30' });
    expect(chatDay('2026-10-24T21:30:00Z', sunday)).toEqual({ group: 'woche', label: 'Gestern' });
  });
});

describe('the chat list in groups', () => {
  test('keeps the order it was given within a group and leaves out an empty group', () => {
    const chats = [
      { id: 'a', updatedAt: '2026-12-16T08:41:00Z' },
      { id: 'b', updatedAt: '2026-12-16T07:16:00Z' },
      { id: 'c', updatedAt: '2026-11-27T12:00:00Z' },
    ];
    expect(
      groupChats(chats, WEDNESDAY).map(({ group, chats: members }) => [
        group,
        members.map(({ chat, label }) => `${chat.id} ${label}`),
      ]),
    ).toEqual([
      ['heute', ['a 09:41', 'b 08:16']],
      ['aelter', ['c 27.11.']],
    ]);
  });
});

describe('when a chat began, beside its title', () => {
  test('today and yesterday read Heute and Gestern with the Berlin time', () => {
    expect(chatBegan('2026-12-16T08:38:00Z', WEDNESDAY)).toBe('Heute, 09:38');
    expect(chatBegan('2026-12-15T16:05:00Z', WEDNESDAY)).toBe('Gestern, 17:05');
  });

  test('earlier days of this week give their weekday, older chats their date', () => {
    expect(chatBegan('2026-12-14T07:00:00Z', WEDNESDAY)).toBe('Mo, 08:00');
    expect(chatBegan('2026-12-13T12:00:00Z', WEDNESDAY)).toBe('13.12., 13:00');
  });
});
