'use client';

import * as React from 'react';
import * as AvatarPrimitive from '@radix-ui/react-avatar';

import { cn } from '@/lib/utils';

function Avatar({ className, ...props }: React.ComponentProps<typeof AvatarPrimitive.Root>) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn('relative flex size-8 shrink-0 overflow-hidden rounded-full', className)}
      {...props}
    />
  );
}

function AvatarImage({ className, ...props }: React.ComponentProps<typeof AvatarPrimitive.Image>) {
  return (
    <AvatarPrimitive.Image
      data-slot="avatar-image"
      className={cn('aspect-square size-full', className)}
      {...props}
    />
  );
}

function AvatarFallback({ className, ...props }: React.ComponentProps<typeof AvatarPrimitive.Fallback>) {
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn('bg-muted flex size-full items-center justify-center rounded-full', className)}
      {...props}
    />
  );
}

export { Avatar, AvatarImage, AvatarFallback };

/** One accessible name includes the people behind the overflow count. */
export function InitialsStack({
  people,
  limit = 3,
  names,
}: {
  people: readonly { name: string; initials: string }[];
  limit?: number;
  names?: boolean;
}) {
  if (!people.length) return <span className="text-muted-foreground">–</span>;
  const full = people.map(({ name }) => name).join(', ');
  const circle =
    'inline-flex size-6.5 shrink-0 items-center justify-center rounded-full bg-muted text-2xs font-medium ring-2 ring-card';
  return (
    <span role="img" aria-label={full} title={full} className="inline-flex max-w-full items-center gap-2">
      <span className="flex -space-x-1">
        {people.slice(0, limit).map(({ initials, name }, index) => (
          <span data-slot="avatar" className={circle} key={name + index}>
            {initials}
          </span>
        ))}
        {people.length > limit && <span className={circle}>+{people.length - limit}</span>}
      </span>
      {names && <span className="truncate">{full}</span>}
    </span>
  );
}
