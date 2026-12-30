import type { ReactNode } from 'react';
import { RecordNavigation } from '@/components/shared/record-title';

// Keep the next record title available across the list and record layouts.
export default function ServiceLayout({ children }: { children: ReactNode }) {
  return <RecordNavigation>{children}</RecordNavigation>;
}
