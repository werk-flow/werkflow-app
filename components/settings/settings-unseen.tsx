import type { ReactNode } from 'react';

import { skeletonProps } from '@/components/ui/skeleton';

/** Words or a pill that keep their place without being said, while `loading` holds. */
export function Unseen({ loading = true, children }: { loading?: boolean; children: ReactNode }) {
  if (!loading) return children;
  return (
    <span {...skeletonProps('min-w-0')}>
      <span className="invisible flex">{children}</span>
    </span>
  );
}
