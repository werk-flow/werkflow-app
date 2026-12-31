import type { ComponentProps, ReactNode } from 'react';

import { ListDayFrame } from '@/components/shared/list-day';
import { PageHeader } from '@/components/shared/page-header';

/** The day's page with its title. The parts of the day (list-day.tsx) stay free of the header's code. */
export function ListDayPage({
  title,
  children,
}: Pick<ComponentProps<typeof PageHeader>, 'title'> & { children: ReactNode }) {
  return <ListDayFrame header={<PageHeader pattern="list-page" title={title} />}>{children}</ListDayFrame>;
}
