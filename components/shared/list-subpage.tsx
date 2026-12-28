import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';

import { SubpageHeader } from '@/components/shared/subpage-header';
import { Button } from '@/components/ui/button';

/** What a list subpage says above its list. */
export type ListSubpageCopy = { title: string; description: string; action: string };

/**
 * The one layout of a list subpage: the title row with its create button, and the list. `button`
 * draws the button around the copy's icon and label; the page and `ListSubpageSkeleton` fill it.
 */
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

/** The same subpage while its route loads: the button is there and disabled. */
export function ListSubpageSkeleton({ copy, children }: { copy: ListSubpageCopy; children: ReactNode }) {
  return (
    <ListSubpageFrame copy={copy} button={(label) => <Button disabled>{label}</Button>}>
      {children}
    </ListSubpageFrame>
  );
}
