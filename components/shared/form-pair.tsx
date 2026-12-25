import type { ReactElement } from 'react';

/** A pair stays together on desktop and follows the field order on phones. A loading page draws it on the server. */
export function FormPair({ children }: { children: readonly [ReactElement, ReactElement] }) {
  return <div className="grid grid-cols-1 gap-4 sm:gap-x-6 md:grid-cols-2">{children}</div>;
}
