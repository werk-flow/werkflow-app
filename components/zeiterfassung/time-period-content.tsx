import { TimePeriodRecord } from './time-period-record';
import { PeriodFacts, closeBlockerSentences } from './time-period-record-frame';
import type { getTimeAccountAccess } from '@/lib/time-accounts/actions';
import type { TimePeriodDetail } from '@/lib/time-accounts/queries';
import { periodCloseState } from '@/lib/time-accounts/period-finding-groups';
import { TimePeriodCloseForm } from './time-period-close-form';
import { TimePeriodStateBadge } from './time-period-state-badge';
import { TimePeriodFindings } from './time-period-findings';
import { TimePeriodExportStep, TimePeriodExports } from './time-period-payroll-export';
import { TimePeriodResults } from './time-period-results';
type Access = Awaited<ReturnType<typeof getTimeAccountAccess>>;
function periodStep(detail: TimePeriodDetail, access: Access, counts: ReturnType<typeof periodCloseState>) {
  if (detail.period.state !== 'closed') {
    if (!detail.canClose) return {};
    return {
      next: {
        region: (
          <TimePeriodCloseForm
            periodId={detail.period.id}
            blockers={closeBlockerSentences({ ...counts, hasCalculation: detail.calculation !== null })}
          />
        ),
      },
    };
  }
  if (!access.canExportPayroll) return {};
  return {
    next: {
      region: (
        <TimePeriodExportStep
          isOffice={access.isOffice}
          periodId={detail.period.id}
          latestId={detail.readyExportId}
        />
      ),
    },
  };
}

/** Render findings and result rows on the server. No source fingerprint, document id or raw explanation crosses the read boundary. */
export function TimePeriodContent({ read, access }: { read: TimePeriodDetail | null; access: Access }) {
  const counts = read && periodCloseState(read);
  const canPrepare = access.isOffice && read?.period.state !== 'closed';
  return (
    <TimePeriodRecord
      read={
        read && counts
          ? {
              period: read.period,
              canPrepare,
              canReopen: access.isAdmin && read.period.state === 'closed',
              badge: <TimePeriodStateBadge state={read.period.state} />,
              ...periodStep(read, access, counts),
              findings: (
                <TimePeriodFindings
                  periodId={read.period.id}
                  findings={read.findings}
                  liveSessions={counts.liveSessions}
                  monthDifferences={read.monthDifferences}
                  viewer={access}
                />
              ),
              results: <TimePeriodResults results={read.results} canPrepare={canPrepare} />,
              employeeCount: read.results.length,
              facts: <PeriodFacts counts={{ ...counts, employeeCount: read.results.length }} />,
              payroll:
                access.canExportPayroll && (read.period.state !== 'closed' || read.exports.length > 0) ? (
                  <TimePeriodExports
                    isOffice={access.isOffice}
                    files={read.exports.map(({ id, state, version, createdAt }) => ({
                      id,
                      state,
                      version,
                      createdAt,
                    }))}
                    closed={read.period.state === 'closed'}
                  />
                ) : null,
            }
          : null
      }
    />
  );
}
