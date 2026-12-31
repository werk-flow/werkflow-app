import type { ReactElement } from 'react';

import { WorkTemplatesContentSkeleton } from '@/components/loading-states/work-templates-page-skeleton';

export default function Loading(): ReactElement {
  return <WorkTemplatesContentSkeleton />;
}
