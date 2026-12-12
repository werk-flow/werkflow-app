import * as React from 'react';
import Link from 'next/link';

import { cn } from '@/lib/utils';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';

/**
 * A link inside running text, such as a helper text or a sentence that names
 * a record. It is always underlined: next to muted text, the orange link
 * color alone is not told apart in every theme (WCAG 1.4.1, axe
 * `link-in-text-block`). A standalone link uses `Button variant="link"`.
 */
export function TextLink({ className, ...props }: React.ComponentProps<typeof Link>): React.JSX.Element {
  return (
    <Link
      data-slot="text-link"
      className={cn(
        'rounded-sm text-primary-text underline underline-offset-2 hover:text-primary-text-hover active:text-primary-text-active',
        'focus-control',
        PRESS_FEEDBACK_CLASS,
        FIELD_WORKER_TARGET_CLASS,
        'max-sm:[body:has([data-field-worker])_&]:inline-flex max-sm:[body:has([data-field-worker])_&]:items-center',
        className,
      )}
      {...props}
    />
  );
}
