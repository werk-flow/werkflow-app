/**
 * The employee shell marks its main region with `data-field-worker`. Below 640 px or with a
 * coarse primary pointer, targets across the document grow to at least 44 × 44 CSS px.
 * Shell controls and portals follow the same rule. The calendar's tracks grow with them (`--calendar-track`).
 */
export const FIELD_WORKER_TARGET_CLASS = 'touch-target';

/** A compact frame grows with its employee controls. */
export const FIELD_WORKER_AUTO_HEIGHT_CLASS = 'touch-frame';

/** Calendar columns grow with their targets, so adjacent buttons never overlap. */
export const FIELD_WORKER_CALENDAR_CLASS = 'touch-calendar';

/** Links inside list rows keep a contiguous touch target. */
export const FIELD_WORKER_ROW_LINK_CLASS = 'row-links';
