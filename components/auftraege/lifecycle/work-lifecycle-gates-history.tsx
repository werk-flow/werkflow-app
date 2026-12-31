'use client';

import { EmptyState } from '@/components/ui/empty-state';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { formatBerlinDateTime } from '@/lib/utils';
import { WORK_EXECUTION_LABELS, type WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';

import type { CompletionGateKey, FailingCompletionGate } from './work-lifecycle-completion-gates';

type CompletionCheck = { key: CompletionGateKey; text: string };

/** The completion checks as lines: those among `failures` apart from the rest. */
export function completionChecks(
  { gates }: WorkLifecycleSnapshot,
  extraRows: readonly CompletionCheck[] = [],
  failures: readonly FailingCompletionGate[] = [],
) {
  const rows: CompletionCheck[] = [
    {
      key: 'incompleteRequiredInstructions',
      text:
        gates.incompleteRequiredInstructions === 1
          ? '1 erforderlicher Arbeitsschritt offen'
          : `${gates.incompleteRequiredInstructions} erforderliche Arbeitsschritte offen`,
    },
    {
      key: 'openCompletionDependencies',
      text: `${gates.openCompletionDependencies} Abschlussvoraussetzungen offen`,
    },
    { key: 'activeJobClocks', text: `${gates.activeJobClocks} laufende Zeiterfassungen` },
    {
      key: 'incompleteProjectChildren',
      text: `${gates.incompleteProjectChildren} nicht abgeschlossene Aufträge`,
    },
    {
      key: 'incompleteInstructionEvidence',
      text: `${gates.incompleteInstructionEvidence} erforderliche Nachweise offen`,
    },
    ...extraRows,
  ];
  const checks = (open: boolean) =>
    rows
      .filter((row) => failures.some((gate) => gate.key === row.key) === open)
      .map((row) => <p key={row.key}>{row.text}</p>);
  return {
    open: checks(true),
    rest: (
      <div className="space-y-1 text-sm">
        {checks(false)}
        <p>{gates.measurementArtifacts} Aufmaße erfasst</p>
        <p>{gates.openDefects} offene Mängel</p>
        <p>{gates.pendingFormalApprovals} formale Freigaben offen</p>
        <p>{gates.requiredCustomerDecisions} erforderliche Kundenentscheidungen offen</p>
        <p>{gates.requiredSignatures} erforderliche Unterschriften offen</p>
        <p className="text-muted-foreground">
          {gates.notAssessable.length > 0
            ? `${gates.notAssessable.length} weitere Prüfpunkte sind noch nicht bewertbar.`
            : 'Alle bekannten Prüfpunkte sind bewertbar.'}
        </p>
      </div>
    ),
  };
}

export const NO_HISTORY = (
  <EmptyState
    size="compact"
    title="Noch keine Änderung protokolliert."
    reason="Der Status dieser Arbeit hat sich seit dem Anlegen nicht geändert."
    nextStep="Jeder Wechsel erscheint hier mit Zeit und Person."
  />
);

export function workLifecycleGatesAndHistory(snapshot: WorkLifecycleSnapshot) {
  return (
    <FormDisclosure label="Abschlussprüfungen und Verlauf">
      <div className="grid gap-4 pt-3 md:grid-cols-2">
        {completionChecks(snapshot).rest}
        <div className="space-y-2">
          {snapshot.history.length === 0
            ? NO_HISTORY
            : snapshot.history.map((event) => (
                <div key={event.id} className="border-l-2 pl-3 text-sm">
                  <p>{event.to_state ? WORK_EXECUTION_LABELS[event.to_state] : 'Automatische Ableitung'}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatBerlinDateTime(event.created_at)}
                    {event.reason ? ` · ${event.reason}` : ''}
                  </p>
                </div>
              ))}
        </div>
      </div>
    </FormDisclosure>
  );
}
