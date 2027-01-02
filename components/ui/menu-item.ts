import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';

/** One menu item, in a `DropdownMenu` and in a row's own menu. `data-variant` names the destructive one. */
export const MENU_ITEM_CLASS = cn(
  PRESS_FEEDBACK_CLASS,
  FIELD_WORKER_TARGET_CLASS,
  "highlighted:bg-hover highlighted:text-hover-foreground data-[variant=destructive]:text-destructive data-[variant=destructive]:highlighted:bg-destructive-soft data-[variant=destructive]:highlighted:text-destructive data-[variant=destructive]:*:[svg]:!text-destructive [&_svg:not([class*='text-'])]:text-muted-foreground relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm focus-surface select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-8 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
);
