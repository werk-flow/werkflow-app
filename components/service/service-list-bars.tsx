import type { ReactNode } from 'react';

// The filter strips of the service lists. A list and its skeleton fill the same slots: below `md`
// one control per line, from `md` the search takes the width the others leave.

export function ServiceCaseListBar({ search, status }: { search: ReactNode; status: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 md:flex-row">
      <div className="md:flex-1">{search}</div>
      <div className="w-full md:w-60">{status}</div>
    </div>
  );
}

export function EquipmentListBar({
  search,
  category,
  archived,
}: {
  search: ReactNode;
  category: ReactNode;
  archived: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center">
      <div className="md:flex-1">{search}</div>
      <div className="w-full md:w-64">{category}</div>
      {archived}
    </div>
  );
}
