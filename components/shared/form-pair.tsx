import type { ReactElement } from 'react';

import { cn } from '@/lib/utils';

/**
 * A pair stays together on desktop and follows the field order on phones. A second field that is `false` right
 * now leaves the row to the first. A loading page draws it on the server.
 */
export function FormPair({ children }: { children: readonly [ReactElement, ReactElement | false] }) {
  return (
    <div className={cn('grid grid-cols-1 gap-4', children[1] && 'sm:gap-x-6 md:grid-cols-2')}>{children}</div>
  );
}
