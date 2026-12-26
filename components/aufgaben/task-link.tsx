'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { formatOpenSince } from '@/lib/attention/task-sections';
import Link from 'next/link';
import { ListRow } from '@/components/ui/list-row';

type TaskLinkProps = {
  href: string;
  ariaLabel: string;
  sourceId: string;
  title: string;
  wrap?: boolean;
  children: ReactNode;
};

// Start and Aufgaben share the wording and destination of each task.
export const TaskPresentation = createContext<((props: TaskLinkProps) => ReactNode) | null>(null);

export function TaskLink(props: TaskLinkProps) {
  const present = useContext(TaskPresentation);
  if (present) return present(props);
  const { href, ariaLabel, sourceId, title, children, wrap } = props;
  return (
    <ListRow asChild interactive variant="plain">
      <Link href={href} aria-label={ariaLabel} data-task-source={sourceId}>
        <p className={wrap ? 'text-sm font-medium wrap-anywhere' : 'truncate text-sm font-medium'}>{title}</p>
        {children}
      </Link>
    </ListRow>
  );
}

export function StartAge({ days }: { days: number }) {
  return useContext(TaskPresentation) ? null : ` · ${formatOpenSince(days)}`;
}
