/**
 * Geometry rounds are plain registry rows, like the other audit definitions. An area whose every
 * case is excluded has no row (lib/testing/skeleton-geometry/rounds.ts says how they return).
 */
export const SKELETON_AUDIT_DEFINITIONS: readonly (readonly [string, string, readonly string[]])[] = [
  ['layout:skeletons:work', 'layout/skeletons-work.spec.ts', ['*']],
  ['layout:skeletons:work-2', 'layout/skeletons-work-2.spec.ts', ['*']],
  ['layout:skeletons:job', 'layout/skeletons-job.spec.ts', ['*']],
  ['layout:skeletons:requests', 'layout/skeletons-requests.spec.ts', ['*']],
  ['layout:skeletons:requests-2', 'layout/skeletons-requests-2.spec.ts', ['*']],
  ['layout:skeletons:templates', 'layout/skeletons-templates.spec.ts', ['*']],
  ['layout:skeletons:customers', 'layout/skeletons-customers.spec.ts', ['*']],
  ['layout:skeletons:planning', 'layout/skeletons-planning.spec.ts', ['*']],
  ['layout:skeletons:people', 'layout/skeletons-people.spec.ts', ['*']],
  ['layout:skeletons:people-2', 'layout/skeletons-people-2.spec.ts', ['*']],
  ['layout:skeletons:personnel', 'layout/skeletons-personnel.spec.ts', ['*']],
  ['layout:skeletons:settings', 'layout/skeletons-settings.spec.ts', ['*']],
  ['layout:skeletons:settings-2', 'layout/skeletons-settings-2.spec.ts', ['*']],
  ['layout:skeletons:settings-3', 'layout/skeletons-settings-3.spec.ts', ['*']],
  ['layout:skeletons:settings-4', 'layout/skeletons-settings-4.spec.ts', ['*']],
  ['layout:skeletons:settings-5', 'layout/skeletons-settings-5.spec.ts', ['*']],
  ['layout:skeletons:settings-6', 'layout/skeletons-settings-6.spec.ts', ['*']],
  ['layout:skeletons:documents', 'layout/skeletons-documents.spec.ts', ['*']],
  ['layout:skeletons:inventory', 'layout/skeletons-inventory.spec.ts', ['*']],
  ['layout:skeletons:inventory-2', 'layout/skeletons-inventory-2.spec.ts', ['*']],
  ['layout:skeletons:inventory-3', 'layout/skeletons-inventory-3.spec.ts', ['*']],
  ['layout:skeletons:commercial', 'layout/skeletons-commercial.spec.ts', ['*']],
  ['layout:skeletons:commercial-2', 'layout/skeletons-commercial-2.spec.ts', ['*']],
  ['layout:skeletons:service', 'layout/skeletons-service.spec.ts', ['*']],
  ['layout:skeletons:service-2', 'layout/skeletons-service-2.spec.ts', ['*']],
  ['layout:skeletons:service-3', 'layout/skeletons-service-3.spec.ts', ['*']],
  ['layout:skeletons:field', 'layout/skeletons-field.spec.ts', ['*']],
  ['layout:skeletons:field-2', 'layout/skeletons-field-2.spec.ts', ['*']],
];
