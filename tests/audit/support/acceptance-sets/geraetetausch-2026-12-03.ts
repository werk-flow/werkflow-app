import { acceptanceSet } from '../acceptance-sets';

/**
 * werk-flow/werkflow-planning#677 of 2026-12-03: the replace dialog of an
 * Anlage whose plan belongs to a Wartungsvertrag, the plan set to „Endet mit
 * dem alten Gerät“ by default, for Admin and Büro. The screen before the
 * change is the same opener on `main`, where the plan is carried over.
 */
acceptanceSet({
  id: 'geraetetausch-2026-12-03',
  captures: (['admin', 'buero'] as const).map((role) => ({
    id: `${role}-anlage-ersetzen`,
    role,
    route: '/service/anlagen/[equipmentNumber]',
    view: { kind: 'dialog', opener: 'service.equipment-replace' },
    widths: [1280, 375],
    schemes: ['light', 'dark'],
    // The plan's choice sits below the form fields.
    reveal: 'Was passiert mit dem Plan?',
  })),
  standalone: [],
});
