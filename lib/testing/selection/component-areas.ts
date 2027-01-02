import type { TestGroup } from './test-groups';

/**
 * The component contracts by area: `ui:contracts:<area>` takes each spec under tests/ui-contracts/
 * that an entry names, `<entry>.spec.ts` exactly or, for an entry ending in `-`, every spec whose
 * name starts with it. Every spec belongs to exactly one area (test-groups.test.ts). A CI plan
 * selects areas by their own specs; a change the contract bundle reaches selects every area
 * (fast-tier.ts), each narrowed to the specs it can affect (component-specs.ts).
 */
const COMPONENT_AREAS: readonly (readonly [string, readonly string[], readonly string[]])[] = [
  ['calendar', ['calendar', 'calendar-', 'planning-options'], ['planning']],
  [
    'time',
    [
      'absences',
      'approvals',
      'break-rule-week',
      'clock-',
      'correction-timeline',
      'entry-details',
      'offline-clock',
      'own-vacation',
      'team-qualifications',
      'time-',
      'vacation-request',
    ],
    ['time', 'personnel'],
  ],
  [
    'work',
    [
      'billing-review',
      'charging-basis',
      'document-',
      'draft-',
      'edit-job',
      'lifecycle-',
      'material-',
      'office-job-recovery',
      'office-project-page',
      'office-record-order',
      'office-material-readiness',
      'service-evidence-link',
      'service-lists',
      'service-report-delivery',
      'maintenance-billing',
      'maintenance-contract',
      'maintenance-lists',
      'maintenance-page',
      'maintenance-settings',
      'site-access',
      'work-',
    ],
    ['work', 'service', 'documents'],
  ],
  [
    'inventory',
    [
      'accounting-handover',
      'accounting-month',
      'accounting-months',
      'article-terms',
      'inventory-',
      'incoming-invoices',
      'incoming-record',
      'incoming-payments',
      'incoming-comparison',
      'incoming-credits',
      'incoming-reversals',
      'incoming-decision',
      'incoming-values',
      'open-items',
      'supplier-catalog',
      'textbausteine',
      'wholesaler-import',
    ],
    ['inventory', 'commercial'],
  ],
  [
    'sales',
    [
      'invoice-draft',
      'invoice-editor',
      'list-previews',
      'invoice-sends',
      'invoice-return',
      'invoice-settings',
      'leistungen',
      'offer-delivery',
      'offer-detail-frame',
      'offer-pdf',
      'offer-position-layout',
      'offer-work-link',
      'offers',
    ],
    ['inventory', 'commercial'],
  ],
  ['customers', ['billing-parties', 'client-relations', 'customer', 'customer-', 'request-'], ['customers']],
  [
    'organization',
    [
      'account-deletion',
      'account-security',
      'accounting-settings',
      'ai-settings',
      'automation-case',
      'automation-case-pdf',
      'automations',
      'profile-settings',
      'ki-approval',
      'ki-chat',
      'ki-panel',
      'ki-rows',
      'ki-files',
      'ki-navigation',
      'ki-memory',
      'ki-start',
      'auth-url-',
      'company-',
      'join-requests',
      'member-role',
      'personnel-lifecycle',
      'personnel-terms',
      'organization',
      'organization-',
      'personnel-settings',
      'wholesaler-settings',
      'billing-settings',
    ],
    ['personnel', 'standalone'],
  ],
  ['reports', ['problem-report', 'support-'], ['*']],
  // Its browser-side import of the redraw bundle has no resolvable path, so it runs for every code
  // change (fast-tier.ts); alone, that costs seconds.
  ['report-redraw', ['problem-report-redraw'], ['*']],
  // How the shared parts look and measure; `fields` and `shell` hold how they behave.
  [
    'design',
    [
      'audit-measures',
      'drift-measures',
      'drift-layouts',
      'field-record',
      'field-record-sections',
      'drift-fonts',
      'whole-height',
      'section-count',
      'skeleton-geometry',
      'foundation',
      'list-row-fill',
      'presentation',
      'record-compare-facts',
      'record-path',
      'table-columns',
      'weekly-numbers',
    ],
    ['*'],
  ],
  // Fields, dialogs and where the focus goes.
  [
    'fields',
    [
      'controls',
      'focus',
      'return-focus',
      'return-focus-month',
      'forgiving-field',
      'lazy-dialog',
      'options',
      'dialog-',
    ],
    ['*'],
  ],
  [
    'shell',
    [
      'acceptance-in-flight',
      'browser-observation',
      'busy-elements',
      'wait-line',
      'global-search',
      'header-slot-hydration',
      'hydration-settle',
      'interaction',
      'interaction-audit',
      'journey-clicks',
      'job-list-filters',
      'worker-job-list',
      'office-job-list',
      'list-navigation',
      'locator-observation',
      'markers',
      'office-start',
      'offline-retry',
      'offline-today',
      'owner-start',
      'photo-viewer',
      'receiver-navigation',
      'route-refresh',
      'tick-without-page',
      'next-queue',
      'live-read-cause',
      'sidebar',
      'streamed-content',
      'aufgaben',
      'refused-phone-work',
      'task-section-anchor',
      'task-sections',
      'today-refresh',
      'worker-start',
    ],
    ['*'],
  ],
];

/** Whether a component area entry names a spec: `<entry>.spec.ts`, or any spec it starts when it ends in `-`. */
export function componentAreaOwns(entry: string, file: string): boolean {
  const name = file.split('/').at(-1) ?? file;
  return entry.endsWith('-') ? name.startsWith(entry) : name === `${entry}.spec.ts`;
}

/** The component areas over the contract specs: one process-isolated, untimed group each. */
export function componentAreaGroups(contracts: readonly string[]): TestGroup[] {
  return COMPONENT_AREAS.map(([area, entries, scopes]) => ({
    id: `ui:contracts:${area}`,
    kind: 'ui',
    files: contracts.filter((file) => entries.some((entry) => componentAreaOwns(entry, file))),
    scopes,
    isolation: 'process',
    timing: { requireFreshness: false, requireReadiness: false, exclusive: false },
  }));
}

/** A former group id that names every group of its kind: `--group ui:contracts` runs every component area. */
const GROUP_ALIASES: Readonly<Record<string, TestGroup['kind']>> = { 'ui:contracts': 'ui' };

/** The requested group ids with each alias replaced by the groups of its kind, in registry order. */
export function expandGroupAliases(ids: readonly string[], groups: readonly TestGroup[]): string[] {
  return [
    ...new Set(
      ids.flatMap((id) => {
        const kind = Object.hasOwn(GROUP_ALIASES, id) ? GROUP_ALIASES[id] : undefined;
        return kind ? groups.filter((group) => group.kind === kind).map((group) => group.id) : [id];
      }),
    ),
  ];
}
