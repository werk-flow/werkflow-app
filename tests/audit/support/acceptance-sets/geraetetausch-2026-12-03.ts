import { acceptanceSet } from '../acceptance-sets';

/** The replacement default and its optional pre-filled contract and successor plan, for both office roles. */
acceptanceSet({
  id: 'geraetetausch-2026-12-03',
  captures: (['admin', 'buero'] as const).flatMap((role) => [
    {
      id: `${role}-anlage-ersetzen`,
      role,
      route: '/service/anlagen/[equipmentNumber]',
      view: { kind: 'dialog', opener: 'service.equipment-replace' },
      widths: [1280, 375] as const,
      schemes: ['light', 'dark'],
      // The plan's choice sits below the form fields.
      reveal: 'Was passiert mit dem Plan?',
    },
    ...(['result', 'contract', 'plan'] as const).map((step) => ({
      id: `${role}-nachfolger-${step}`,
      role,
      route: '/service/anlagen/[equipmentNumber]' as const,
      view: { kind: 'dialog' as const, opener: `service.replacement-${step}` as const },
      widths: [1280, 375] as const,
      schemes: ['light', 'dark'] as const,
    })),
  ]),
  standalone: [],
});
