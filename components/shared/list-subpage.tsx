import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';

import { SubpageHeader } from '@/components/shared/subpage-header';

/** What a list subpage says above its list. */
export type ListSubpageCopy = { title: string; description: string; action: string };

/** The page supplies the button around the shared create icon and label. */
export function ListSubpageFrame({
  copy: { title, description, action },
  button,
  children,
}: {
  copy: ListSubpageCopy;
  button: (label: ReactNode) => ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-6">
      <SubpageHeader
        title={title}
        description={description}
        actions={button(
          <>
            <Plus className="size-4" />
            {action}
          </>,
        )}
      />
      {children}
    </div>
  );
}
