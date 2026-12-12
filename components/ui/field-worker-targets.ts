/**
 * The field worker's touch targets (werkflow-design, "Density and layout"):
 * for the employee role the app shell marks its main region with
 * `data-field-worker`, and on a phone every registered target in that document
 * grows to 44 x 44 CSS px, including shell controls and portals. Managers keep their compact density on every screen, and
 * a field worker keeps it from the tablet breakpoint on.
 */

/** A button or a tab: at least 44 x 44 px on a field worker's phone. */
export const FIELD_WORKER_TARGET_CLASS = 'field-worker-target';

/** A compact frame grows with its employee controls on the phone. */
export const FIELD_WORKER_AUTO_HEIGHT_CLASS = 'field-worker-auto-height';

/** Calendar columns grow with their targets, so adjacent buttons never overlap. */
export const FIELD_WORKER_CALENDAR_CLASS = 'field-worker-calendar';

/** Links inside list rows keep a contiguous touch target. */
export const FIELD_WORKER_ROW_LINK_CLASS = 'field-worker-row-links';
