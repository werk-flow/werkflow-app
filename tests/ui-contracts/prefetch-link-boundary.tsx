import type { ComponentProps, ReactElement } from 'react';

/** `next/link` without the Next router. It shows whether the app asked for a prefetch in view. */
export default function Link({
  prefetch,
  ...props
}: ComponentProps<'a'> & { prefetch?: boolean }): ReactElement {
  return <a {...props} data-automatic-prefetch={String(prefetch)} />;
}
