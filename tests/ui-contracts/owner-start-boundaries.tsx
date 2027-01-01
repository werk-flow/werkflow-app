import type { OfficeStartRead } from '@/components/dashboard/office-start-sections';
import { OwnerStartView } from '@/components/dashboard/owner-start';
import type { AttentionTask } from '@/lib/attention/types';

const BUSINESS_DATE = '2026-11-19';

function maintenance(sourceId: string, dueDate: string, overdue: boolean): AttentionTask {
  return {
    sourceType: 'maintenance_due',
    sourceId,
    equipmentLabel: 'Gasbrennwertkessel',
    siteName: 'Heizzentrale Lindenhof',
    dueDate,
    overdue,
    href: '/service/wartung?q=WPL-2026-0007',
  };
}

function callback(sourceId: string, requestNumber: string, callbackDueAt: string): AttentionTask {
  return {
    sourceType: 'client_request_callback_overdue',
    sourceId,
    requestNumber,
    summary: 'Heizung fällt aus',
    urgency: 'normal',
    callbackDueAt,
    ownerName: 'Erika Musterfrau',
    ownerUnavailable: false,
    assignedToMe: false,
  };
}

/**
 * Admin's Aufgaben on Thursday, 19 November 2026: two corrections and a vacation request Admin
 * approves, a colleague's account deletion, a session approval and an open dispatch question.
 */
const TASKS: AttentionTask[] = [
  {
    sourceType: 'time_correction_approval',
    sourceId: '00000000-0000-4000-8000-000000000301',
    personName: 'Max Mustermann',
    correctionLabel: 'Vergessene Stempelung',
    stateVersion: '1',
    openSinceDays: 1,
  },
  {
    sourceType: 'time_change_request_approval',
    sourceId: '00000000-0000-4000-8000-000000000302',
    personName: 'Max Mustermann',
    requestType: 'edit',
    openSinceDays: 0,
  },
  {
    sourceType: 'time_session_approval',
    sourceId: '00000000-0000-4000-8000-000000000303',
    personName: 'Max Mustermann',
    date: '2026-11-18',
    jobTitle: null,
    openSinceDays: 1,
  },
  {
    sourceType: 'vacation_request_approval',
    sourceId: '00000000-0000-4000-8000-000000000304',
    personName: 'Max Mustermann',
    startDate: '2026-12-21',
    endDate: '2026-12-23',
    dayPortion: 'full',
    totalDays: 3,
    openSinceDays: 2,
  },
  {
    sourceType: 'account_deletion_request',
    sourceId: '00000000-0000-4000-8000-000000000305',
    userId: '00000000-0000-4000-8000-000000000306',
    personName: 'Max Mustermann',
    requestedAt: '2026-11-18T08:00:00.000Z',
  },
  {
    sourceType: 'dispatch_challenge_open',
    sourceId: '00000000-0000-4000-8000-000000000501',
    personName: 'Max Mustermann',
    reason: 'Ersatzteil fehlt noch',
    jobTitle: 'Therme warten',
    acknowledgementId: '00000000-0000-4000-8000-000000000502',
    stateVersion: '1',
  },
];

/** Tasks that are no exception yet: a callback overdue for one workday and a Wartung due next week. */
const NO_EXCEPTIONS: AttentionTask[] = [
  callback('00000000-0000-4000-8000-000000000102', 'AN-2026-102', '2026-11-18T09:00:00.000Z'),
  maintenance('00000000-0000-4000-8000-000000000602', '2026-11-25', false),
];

const replace = () => Promise.resolve();

/** A read in the state the live view reports: current, or stale with its last data. */
function read<T>(state: 'current' | 'stale', data: T): OfficeStartRead<T> {
  return { data, isLoading: false, isStale: state === 'stale', replace };
}

const attention = (tasks: AttentionTask[]) => ({ tasks, businessDate: BUSINESS_DATE });

const CASES = [
  ['filled', read('current', attention(TASKS))],
  ['empty', read('current', attention(NO_EXCEPTIONS))],
  ['attention-stale-empty', read('stale', attention([]))],
] as const;

export function OwnerStartContractFixture() {
  return (
    <>
      {CASES.map(([name, attentionRead]) => (
        <div key={name} data-testid={`owner-start-${name}`}>
          <OwnerStartView attention={attentionRead} />
        </div>
      ))}
    </>
  );
}
