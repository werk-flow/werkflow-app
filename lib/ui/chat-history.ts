import { addLocalDays, formatBerlinLocalDate, getLocalWeekday } from '@werkflow/domain/berlin';
import { formatBerlin } from '@/lib/utils';

// Where a chat stands in the chat list and the time beside its title
// (werk-flow/werkflow-planning#862), by its last activity on the Berlin
// calendar: today's chats show their time, this week's their day, older ones
// their date.

const CHAT_GROUPS = ['heute', 'woche', 'aelter'] as const;
export type ChatGroup = (typeof CHAT_GROUPS)[number];

export const CHAT_GROUP_LABELS: Record<ChatGroup, string> = {
  heute: 'Heute',
  woche: 'Diese Woche',
  aelter: 'Älter',
};

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] as const;

/**
 * The group and the time label of a chat last active at `updatedAt`, seen at
 * `now`. „Diese Woche“ runs from Monday to yesterday; yesterday reads
 * „Gestern“ in either group. A date of an earlier year carries its year.
 */
function chatDay(updatedAt: string, now: Date): { group: ChatGroup; label: string } {
  const today = formatBerlinLocalDate(now);
  const day = formatBerlinLocalDate(updatedAt);
  // A clock a little ahead counts as today, never as a later day.
  if (day >= today) return { group: 'heute', label: formatBerlin(updatedAt, 'time') };
  const monday = addLocalDays(today, -getLocalWeekday(today));
  const group = day >= monday ? 'woche' : 'aelter';
  if (day === addLocalDays(today, -1)) return { group, label: 'Gestern' };
  if (group === 'woche') return { group, label: WEEKDAYS[getLocalWeekday(day)] ?? '' };
  const [year, month, date] = day.split('-');
  return {
    group,
    label: year === today.slice(0, 4) ? `${date}.${month}.` : `${date}.${month}.${year?.slice(2)}`,
  };
}

/** The chats in their groups, in the order they came, leaving out a group without one. */
export function groupChats<T extends { updatedAt: string }>(
  chats: readonly T[],
  now: Date,
): { group: ChatGroup; chats: { chat: T; label: string }[] }[] {
  const grouped = new Map<ChatGroup, { chat: T; label: string }[]>();
  for (const chat of chats) {
    const { group, label } = chatDay(chat.updatedAt, now);
    const members = grouped.get(group);
    if (members) members.push({ chat, label });
    else grouped.set(group, [{ chat, label }]);
  }
  return CHAT_GROUPS.flatMap((group) => {
    const members = grouped.get(group);
    return members ? [{ group, chats: members }] : [];
  });
}

/**
 * When a chat began, beside its title: „Heute, 09:38“, „Gestern, 17:05“, this week's weekday or an older
 * date, each with its time in Berlin.
 */
export function chatBegan(createdAt: string, now: Date): string {
  const { group, label } = chatDay(createdAt, now);
  return `${group === 'heute' ? 'Heute' : label}, ${formatBerlin(createdAt, 'time')}`;
}
