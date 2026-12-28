import type { ReactNode } from 'react';

// What an embedded job list and its loading view both draw. A module without the filter controls:
// a loading view must not download them.

/** The search with the filter button beside it. */
export function filterBarRow({ search, toggle }: { search: ReactNode; toggle: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1">{search}</div>
      {toggle}
    </div>
  );
}
