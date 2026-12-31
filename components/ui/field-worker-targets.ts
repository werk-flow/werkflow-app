/**
 * The employee shell marks its main region with `data-field-worker`. Below 640 px or with a
 * coarse primary pointer, targets across the document grow to at least 44 × 44 CSS px.
 * This includes shell controls and portals outside the main region.
 */
export const FIELD_WORKER_TARGET_CLASS = 'field-worker-target';

/** A compact frame grows with its employee controls. */
export const FIELD_WORKER_AUTO_HEIGHT_CLASS = 'field-worker-auto-height';

/** Calendar columns grow with their targets, so adjacent buttons never overlap. */
export const FIELD_WORKER_CALENDAR_CLASS = 'field-worker-calendar';

/** Links inside list rows keep a contiguous touch target. */
export const FIELD_WORKER_ROW_LINK_CLASS = 'field-worker-row-links';
