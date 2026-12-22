import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';

/** Links, panel tabs and their placeholders share the same row. A view switch sits in a toolbar. */
export function tabStripClass(viewSwitch = false): string {
  return cn(
    'flex min-w-0 max-w-full',
    viewSwitch ? 'view-switch h-11 w-fit gap-4 sm:h-9' : 'gap-5 border-b *:h-9.5',
  );
}

export const PAGE_TAB = cn(
  'inline-flex shrink-0 items-center justify-center gap-1.5 px-px text-action font-medium whitespace-nowrap',
  FIELD_WORKER_TARGET_CLASS,
);

export const INTERACTIVE_TAB = cn(
  PAGE_TAB,
  'relative focus-control focus-visible:-outline-offset-2 transition-colors text-muted-foreground hover:text-foreground',
  'data-[state=active]:text-primary-text data-[state=active]:font-bold data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:bottom-0 data-[state=active]:after:h-0.75 data-[state=active]:after:bg-primary-text',
  PRESS_FEEDBACK_CLASS,
);
