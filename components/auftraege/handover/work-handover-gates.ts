import 'server-only';

import type { WorkHandoverWorkspace } from '@/lib/work-handover/types';

/** The closing checks as the review shows them: only the entries that apply, each with its label. */
export type WorkHandoverGates = {
  activeClocks: number;
  /** Open checks that need a reasoned exception. */
  overrideable: Array<{ key: string; label: string; count: number }>;
  warnings: string[];
  unassessed: string[];
};

const OVERRIDEABLE_GATES: Array<[string, string]> = [
  ['incompleteRequiredInstructions', 'Erforderliche Arbeitsschritte offen'],
  ['reopenedInstructionPredecessors', 'Vorgänger erneut offen'],
  ['incompleteInstructionEvidence', 'Pflichtnachweise fehlen'],
  ['openBlockers', 'Blocker offen'],
  ['openCompletionDependencies', 'Abschlussvoraussetzungen offen'],
  ['incompleteProjectChildren', 'Untergeordnete Aufträge nicht abgeschlossen'],
  ['incompleteChildHandovers', 'Untergeordnete Übergaben fehlen'],
  ['openDefects', 'Mängel offen'],
  ['pendingFormalApprovals', 'Freigaben ausstehend'],
  ['requiredCustomerDecisions', 'Kundenentscheidung ausstehend'],
  ['requiredSignatures', 'Unterschrift ausstehend'],
];

const WARNING_GATES: Array<[string, string]> = [
  ['missingOptionalPhotos', 'Keine optionalen Fotos ausgewählt oder verknüpft'],
  ['missingDispatchContext', 'Kein Einsatzauftrag vorhanden'],
  ['missingTimeContext', 'Keine Zeitbuchung vorhanden'],
  ['missingMaterialContext', 'Kein Materialkontext vorhanden'],
];

const UNASSESSED_FACT_LABELS = {
  time_segment_completeness: 'Vollständigkeit der Zeitsegmente',
  material_consumption: 'Materialverbrauch',
  tool_custody: 'Werkzeugverbleib',
  measurements: 'Vollständigkeit der Aufmaße',
  customer_decision: 'Kundenentscheidung',
  signature: 'Unterschrift',
  billability: 'Abrechenbarkeit',
  invoice_readiness: 'Rechnungsreife',
} satisfies Record<string, string>;
const UNASSESSED_FACT_LABEL_BY_CODE: Record<string, string> = UNASSESSED_FACT_LABELS;

function gateCount(snapshot: WorkHandoverWorkspace['gateSnapshot'], key: string): number {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return 0;
  const value = snapshot[key];
  return typeof value === 'number' ? value : 0;
}

function unassessedFacts(snapshot: WorkHandoverWorkspace['gateSnapshot']): string[] {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return [];
  const value = snapshot.notAssessable;
  return Array.isArray(value)
    ? value.flatMap((entry) =>
        typeof entry === 'string' && UNASSESSED_FACT_LABEL_BY_CODE[entry]
          ? [UNASSESSED_FACT_LABEL_BY_CODE[entry]]
          : [],
      )
    : [];
}

/**
 * Read on the server, so the review's script, which every job page prefetches, carries no list of all
 * possible checks (audit:lab:office, lab.office.job-open).
 */
export function workHandoverGatesOf(snapshot: WorkHandoverWorkspace['gateSnapshot']): WorkHandoverGates {
  return {
    activeClocks: gateCount(snapshot, 'activeJobClocks'),
    overrideable: OVERRIDEABLE_GATES.flatMap(([key, label]) => {
      const count = gateCount(snapshot, key);
      return count > 0 ? [{ key, label, count }] : [];
    }),
    warnings: WARNING_GATES.flatMap(([key, label]) => (gateCount(snapshot, key) > 0 ? [label] : [])),
    unassessed: unassessedFacts(snapshot),
  };
}
