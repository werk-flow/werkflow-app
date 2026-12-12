/**
 * The field worker's touch targets (werkflow-design, "Density and layout"):
 * for the employee role the app shell marks its main region with
 * `data-field-worker`, and on a phone every registered target in that document
 * grows to 44 x 44 CSS px, including shell controls and portals. Managers keep their compact density on every screen, and
 * a field worker keeps it from the tablet breakpoint on.
 */

/** A button or a tab: at least 44 x 44 px on a field worker's phone. */
export const FIELD_WORKER_TARGET_CLASS =
  'max-sm:[body:has([data-field-worker])_&]:min-h-11 max-sm:[body:has([data-field-worker])_&]:min-w-11';

/** A compact frame grows with its employee controls on the phone. */
export const FIELD_WORKER_AUTO_HEIGHT_CLASS = 'max-sm:[body:has([data-field-worker])_&]:h-auto';

/** A calendar's columns grow with its buttons, so adjacent 44 px targets never overlap. */
export const FIELD_WORKER_CALENDAR_CLASS =
  'max-sm:[body:has([data-field-worker])_&]:[--cell-size:--spacing(11)]';

/** The links inside a list row (its title link): at least 44 px tall on a field worker's phone. */
export const FIELD_WORKER_ROW_LINK_CLASS =
  'max-sm:[body:has([data-field-worker])_&_a[href]]:min-h-11 max-sm:[body:has([data-field-worker])_&_a[href]]:min-w-11 max-sm:[body:has([data-field-worker])_&_a[href]]:inline-flex max-sm:[body:has([data-field-worker])_&_a[href]]:items-center';
