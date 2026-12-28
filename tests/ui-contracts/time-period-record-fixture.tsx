import { useEffect, useState } from 'react';
import { TimeAreaFrame } from '@/components/zeiterfassung/time-area-frame';
import { TimePeriodContent } from '@/components/zeiterfassung/time-period-content';
import { TimePeriodDetailSkeleton } from '@/components/zeiterfassung/time-period-record-frame';
import type { TimePeriodDetail } from '@/lib/time-accounts/queries';
import { ContractPathname } from './service-boundaries';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

const date = '2026-11-01';
const account = 'person';
const recorded = {
  minutes: 300,
  entries: Array.from({ length: 4 }, (_, i) => {
    const day = `2026-11-0${i + 1}`;
    return {
      date: day,
      startedAt: day + 'T06:00:00Z',
      endedAt: day + 'T07:15:00Z',
      activityKind: 'work',
      minutes: 75,
    };
  }),
};
type RecordCase =
  | 'period-record'
  | 'period-record-loading'
  | 'period-record-admin'
  | 'period-record-ready'
  | 'period-record-office'
  | 'period-record-approver'
  | 'period-record-reclosed'
  | 'period-record-open-office'
  | 'period-record-open-approver';

export function PeriodRecordFixture({ name }: { name: RecordCase }) {
  const [version, setVersion] = useState(1);
  useEffect(() => {
    const reload = () => setVersion((current) => current + 1);
    window.addEventListener(ROUTE_REFRESH_EVENT, reload);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, reload);
  }, []);
  const closed =
    name === 'period-record-office' ||
    name === 'period-record-admin' ||
    name === 'period-record-approver' ||
    name === 'period-record-reclosed';
  const isOffice = name !== 'period-record-approver' && name !== 'period-record-open-approver';
  const isAdmin =
    name === 'period-record-admin' || (!closed && isOffice && name !== 'period-record-open-office');
  const canClose = !closed && name !== 'period-record-open-office';
  const access = {
    success: true,
    canManage: true,
    managementReadFailed: false,
    isAdmin,
    isOffice,
    canProposeAdjustments: isOffice,
    canExportPayroll: isOffice,
  } as const;
  const detail: TimePeriodDetail = {
    canClose,
    readyExportId: name === 'period-record-office' ? 'payroll' : null,
    period: { id: 'saved', startDate: date, endDate: '2026-11-30', state: closed ? 'closed' : 'prepared' },
    calculation: { id: String(version), version, sourceFingerprint: 'test' },
    results:
      name === 'period-record-ready' || name === 'period-record-approver'
        ? []
        : ['Anna Beispiel', 'Jonas Muster', 'Lea Test', 'Klara Demo', 'Timo Probe'].map(
            (employeeName, i) => ({
              employeeName,
              employeeRecordId: i ? String(i) : account,
              authoritativeTargets: true,
              schoolMinutes: 0,
              outcome: {
                computed: true,
                targetMinutes: 9600,
                creditedMinutes: 9600 + version * 60,
                periodDeltaMinutes: version * 60,
                closingBalanceMinutes: 480,
              },
            }),
          ),
    findings:
      closed || name === 'period-record-ready'
        ? []
        : [
            {
              id: 'blocker',
              employeeRecordId: '1',
              employeeName: 'Jonas Muster',
              kind: 'missing_opening_balance',
              severity: 'close_blocked',
              canApprove: canClose,
              decision: null,
              explanation: {},
            },
            {
              id: 'approve',
              employeeRecordId: account,
              employeeName: 'Anna Beispiel',
              kind: 'unallocated_time',
              severity: 'approval_required',
              canApprove: canClose,
              decision: null,
              explanation: recorded,
            },
          ],
    openSessions: [],
    exports:
      name === 'period-record-office' || name === 'period-record-reclosed'
        ? [
            {
              id: 'payroll',
              version: 1,
              state: 'ready',
              createdAt: '2026-12-01T10:00:00Z',
              documentId: 'file',
            },
          ]
        : [],
  };
  return (
    <ContractPathname value="/zeiterfassung/perioden/saved">
      <TimeAreaFrame nav={null}>
        {name === 'period-record-loading' && version === 1 ? (
          <TimePeriodDetailSkeleton />
        ) : (
          <TimePeriodContent
            read={name === 'period-record-admin' && version === 2 ? null : detail}
            access={access}
          />
        )}
      </TimeAreaFrame>
    </ContractPathname>
  );
}
