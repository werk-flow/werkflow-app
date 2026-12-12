'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ComponentProps, ReactElement } from 'react';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';

type SidebarLinkProps = Omit<ComponentProps<typeof Link>, 'prefetch' | 'href'> & { href: string };

/** Warm only the intended destination; saves must not re-prefetch the whole sidebar. */
export function SidebarLink({
  href,
  onMouseEnter,
  onFocus,
  className,
  ...props
}: SidebarLinkProps): ReactElement {
  const router = useRouter();
  return (
    <Link
      {...props}
      href={href}
      className={cn(PRESS_FEEDBACK_CLASS, FIELD_WORKER_TARGET_CLASS, className)}
      prefetch={false}
      onMouseEnter={(event) => {
        onMouseEnter?.(event);
        if (!event.defaultPrevented) router.prefetch(href);
      }}
      onFocus={(event) => {
        onFocus?.(event);
        if (!event.defaultPrevented) router.prefetch(href);
      }}
    />
  );
}
