import { expect, mock, test } from 'bun:test';

mock.module('server-only', () => ({}));
const { workHandoverGatesOf } = await import('@/components/auftraege/handover/work-handover-gates');

const OVERRIDEABLE = [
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
] as const;
const WARNINGS = [
  ['missingOptionalPhotos', 'Keine optionalen Fotos ausgewählt oder verknüpft'],
  ['missingDispatchContext', 'Kein Einsatzauftrag vorhanden'],
  ['missingTimeContext', 'Keine Zeitbuchung vorhanden'],
  ['missingMaterialContext', 'Kein Materialkontext vorhanden'],
] as const;
const UNASSESSED = [
  ['time_segment_completeness', 'Vollständigkeit der Zeitsegmente'],
  ['material_consumption', 'Materialverbrauch'],
  ['tool_custody', 'Werkzeugverbleib'],
  ['measurements', 'Vollständigkeit der Aufmaße'],
  ['customer_decision', 'Kundenentscheidung'],
  ['signature', 'Unterschrift'],
  ['billability', 'Abrechenbarkeit'],
  ['invoice_readiness', 'Rechnungsreife'],
] as const;
const NONE = { activeClocks: 0, overrideable: [], warnings: [], unassessed: [] };

test('every open closing check reaches the review with its label and count, in the fixed order', () => {
  // The snapshot's own key order must not matter: it is the reverse of the shown order.
  const counts = [...OVERRIDEABLE, ...WARNINGS].map(([key], index) => [key, index + 1] as const).reverse();
  expect(
    workHandoverGatesOf({
      ...Object.fromEntries(counts),
      activeJobClocks: 2,
      notAssessable: UNASSESSED.map(([code]) => code),
    }),
  ).toEqual({
    activeClocks: 2,
    overrideable: OVERRIDEABLE.map(([key, label], index) => ({ key, label, count: index + 1 })),
    warnings: WARNINGS.map(([, label]) => label),
    unassessed: UNASSESSED.map(([, label]) => label),
  });
});

test('a check that is closed, unknown or unreadable is not shown', () => {
  expect(workHandoverGatesOf({})).toEqual(NONE);
  expect(workHandoverGatesOf(null)).toEqual(NONE);
  expect(
    workHandoverGatesOf({
      activeJobClocks: 0,
      openBlockers: 0,
      openDefects: '3',
      missingTimeContext: 0,
      unknownCheck: 4,
      notAssessable: ['unknown_fact', 7],
    }),
  ).toEqual(NONE);
});
