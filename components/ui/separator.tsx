'use client';

import * as React from 'react';
import * as SeparatorPrimitive from '@radix-ui/react-separator';

import { cn } from '@/lib/utils';

type SeparatorProps = React.ComponentProps<typeof SeparatorPrimitive.Root>;

function separatorProps(className?: string) {
  return {
    'data-slot': 'separator',
    className: cn(
      'bg-border shrink-0 data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-px',
      className,
    ),
  };
}

/** Repeated decorative lines need only the horizontal separator's static markup. */
export function decorativeSeparator(className?: string) {
  return <div {...separatorProps(className)} data-orientation="horizontal" role="none" />;
}

export function Separator({
  className,
  orientation = 'horizontal',
  decorative = true,
  ...props
}: SeparatorProps) {
  return (
    <SeparatorPrimitive.Root
      {...separatorProps(className)}
      decorative={decorative}
      orientation={orientation}
      {...props}
    />
  );
}
