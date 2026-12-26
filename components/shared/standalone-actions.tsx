import type { ReactNode } from 'react';

import { ErrorText } from '@/components/ui/error-text';

/**
 * A standalone form's error and its buttons. A file of its own: the organization switcher's join dialog shows
 * them, every start of the app loads the switcher, and `standalone-form.tsx` brings the whole form frame along.
 */
export function StandaloneActions({ children, error }: { children: ReactNode; error?: string | null }) {
  return (
    <>
      {error && (
        <div data-pattern-region="feedback" className="mt-4">
          <ErrorText>{error}</ErrorText>
        </div>
      )}
      <div data-pattern-region="actions" className="mt-6 grid grid-cols-1">
        {children}
      </div>
    </>
  );
}
