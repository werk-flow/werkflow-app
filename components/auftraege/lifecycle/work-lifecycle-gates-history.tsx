'use client';

import { RecordRow } from '@/components/shared/record-rows';
import { SectionTitle } from '@/components/shared/section-title';
import { EmptyState } from '@/components/ui/empty-state';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { formatBerlinDateTime, formatBerlinTime, formatGermanDate } from '@/lib/utils';
import { WORK_EXECUTION_LABELS, type WorkLifecycleSnapshot } from '@/lib/work-lifecycle/types';

import { failingCompletionGates } from './work-lifecycle-completion-gates';

/** On the office page a jump must land on the open checks even after someone closed the disclosure. */
function completionChecks({ gates }: WorkLifecycleSnapshot, office: boolean, blocked: boolean) {
  const rows = [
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
  ];
  if (office && gates.reopenedInstructionPredecessors > 0)
    rows.push({
      key: 'reopenedInstructionPredecessors',
      text:
        gates.reopenedInstructionPredecessors === 1
          ? '1 wieder geöffneter Vorgänger'
          : `${gates.reopenedInstructionPredecessors} wieder geöffnete Vorgänger`,
    });
  if (office && gates.openBlockers > 0)
    rows.push({
      key: 'openBlockers',
      text: gates.openBlockers === 1 ? '1 offener Blocker' : `${gates.openBlockers} offene Blocker`,
    });
  const failures = blocked ? failingCompletionGates(gates) : [];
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

function historyRows(snapshot: WorkLifecycleSnapshot, office: boolean) {
  return (
    <div className={office ? 'divide-y' : 'space-y-2'}>
      {snapshot.history.length === 0 ? (
        <EmptyState
          size="compact"
          title="Noch keine Änderung protokolliert."
          reason="Der Status dieser Arbeit hat sich seit dem Anlegen nicht geändert."
          nextStep="Jeder Wechsel erscheint hier mit Zeit und Person."
        />
      ) : (
        snapshot.history.map((event) =>
          office ? (
            <RecordRow
              key={event.id}
              kind="history"
              date={formatGermanDate(event.created_at)}
              time={formatBerlinTime(event.created_at)}
              dateTime={event.created_at}
            >
              {event.to_state ? WORK_EXECUTION_LABELS[event.to_state] : 'Automatische Ableitung'}
              {event.reason && <p className="text-muted-foreground">{event.reason}</p>}
            </RecordRow>
          ) : (
            <div key={event.id} className="border-l-2 pl-3 text-sm">
              <p>{event.to_state ? WORK_EXECUTION_LABELS[event.to_state] : 'Automatische Ableitung'}</p>
              <p className="text-xs text-muted-foreground">
                {formatBerlinDateTime(event.created_at)}
                {event.reason ? ` · ${event.reason}` : ''}
              </p>
            </div>
          ),
        )
      )}
    </div>
  );
}

export function officeHistory(snapshot: WorkLifecycleSnapshot) {
  return (
    <section id="arbeitsverlauf" tabIndex={-1} className="scroll-mt-28 space-y-2">
      <SectionTitle as="h2" className="text-foreground">
        Verlauf
      </SectionTitle>
      {historyRows(snapshot, true)}
    </section>
  );
}

export function workLifecycleGatesAndHistory({
  snapshot,
  office,
  separateHistory,
}: {
  snapshot: WorkLifecycleSnapshot;
  office: boolean;
  separateHistory: boolean;
}) {
  const checks = completionChecks(snapshot, office, office && snapshot.executionState === 'in_progress');
  if (!office)
    return (
      <FormDisclosure label="Abschlussprüfungen und Verlauf">
        <div className="grid gap-4 pt-3 md:grid-cols-2">
          {checks.rest}
          {historyRows(snapshot, false)}
        </div>
      </FormDisclosure>
    );
  return (
    <>
      {checks.open.length > 0 && (
        <section
          id="abschlusspruefungen"
          tabIndex={-1}
          aria-label="Vor dem Abschließen offen"
          className="scroll-mt-28 space-y-1 text-sm"
        >
          {checks.open}
        </section>
      )}
      <FormDisclosure label="Abschlussprüfungen">{checks.rest}</FormDisclosure>
      {!separateHistory && officeHistory(snapshot)}
    </>
  );
}
