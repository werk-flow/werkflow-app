import { acceptanceSet } from '../acceptance-sets';
import { prepareMaintenanceContract } from '../maintenance-contract-fixture';

// Contract detail, werk-flow/werkflow-planning#651.
acceptanceSet({
  id: 'maintenance-contract-detail-2026-12-03',
  captures: (['admin', 'buero'] as const).flatMap((role) =>
    [
      { id: `${role}-full`, full: true },
      { id: `${role}-empty`, full: false, reveal: 'Noch keine Wartungspläne zugeordnet' },
      { id: `${role}-plans`, full: true, reveal: 'Lindenhof 2' },
      {
        id: `${role}-plans-error`,
        full: true,
        failure: true,
        state: 'error' as const,
        reveal: 'Die Wartungspläne konnten nicht geladen werden',
      },
      { id: `${role}-loading`, full: true, state: 'loading' as const },
    ].map(({ full, failure = false, ...capture }) => ({
      ...capture,
      role,
      route: '/service/wartung/vertraege/[coverageNumber]' as const,
      destination: async (world) => {
        const { coverageNumber: number } = await prepareMaintenanceContract(world, full, failure);
        return { route: `/service/wartung/vertraege/${number}`, heading: `Wartungsvertrag ${number}` };
      },
      view: { kind: 'page' as const, ...(failure ? { serverError: true as const } : {}) },
      widths: [1280, 375],
      schemes: ['light', 'dark'],
    })),
  ),
  standalone: [],
});
