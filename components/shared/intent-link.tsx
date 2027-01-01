'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ComponentProps } from 'react';
import { rowIntentPrefetch } from '@/lib/ui/row-intent';

/**
 * A link into another area that loads its destination on the person's intent instead of when it shows
 * (performance.md, "Prefetch"). It holds the router alone: `useRouter` draws its component again on every
 * navigation.
 */
export function IntentLink({ href, ...props }: Omit<ComponentProps<typeof Link>, 'href'> & { href: string }) {
  const router = useRouter();
  return <Link {...props} href={href} prefetch={false} {...rowIntentPrefetch(() => router.prefetch(href))} />;
}
