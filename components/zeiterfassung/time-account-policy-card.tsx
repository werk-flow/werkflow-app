import { StatusPill } from '@/components/ui/badge';
import { SectionTitle } from '@/components/shared/section-title';
import { StarterTimePolicyForm } from '@/components/zeiterfassung/time-account-settings-forms';
import type { PolicyVersionLine } from '@/lib/time-accounts/policy-versions';
import type { TimeAccountSettingsData } from '@/lib/time-accounts/queries';
import { formatGermanDate } from '@/lib/utils';

/** When a version applies: its span, or the version that replaced it on its start day. */
function versionSpan(line: PolicyVersionLine): string {
  const from = formatGermanDate(line.effectiveFrom);
  if (line.replacedBy !== null) return `ab ${from}, am selben Tag durch Version ${line.replacedBy} ersetzt`;
  return line.validUntil ? `${from} bis ${formatGermanDate(line.validUntil)}` : `ab ${from}`;
}

function PolicyVersionList({ policy }: { policy: TimeAccountSettingsData['policies'][number] }) {
  return (
    <section className="space-y-1" aria-label={`Versionen von ${policy.name}`}>
      <SectionTitle className="text-foreground wrap-anywhere">
        <span>
          {policy.name}
          {policy.isDefault && <span className="text-muted-foreground"> · Standard</span>}
        </span>
      </SectionTitle>
      <ul className="text-sm">
        {policy.versions.map((line) => (
          <li
            key={line.version}
            className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b py-2"
          >
            <span>Version {line.version}</span>
            <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 text-muted-foreground">
              {versionSpan(line)}
              {line.status === 'in_force' && (
                <StatusPill domain="timePolicy" state="in_force">
                  Gilt heute
                </StatusPill>
              )}
              {line.status === 'planned' && (
                <StatusPill domain="timePolicy" state="planned">
                  Geplant
                </StatusPill>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The working-time rules: every version of every policy with the span it
 * applies on, the one in force today marked, and the form for the next one.
 */
export function TimePolicySection({
  policies,
  suggestedStartDate,
}: {
  policies: TimeAccountSettingsData['policies'];
  suggestedStartDate: string;
}) {
  return (
    <StarterTimePolicyForm startDate={suggestedStartDate}>
      {policies.map((policy) => (
        <PolicyVersionList key={policy.id} policy={policy} />
      ))}
    </StarterTimePolicyForm>
  );
}
