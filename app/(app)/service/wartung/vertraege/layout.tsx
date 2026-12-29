import type { ReactNode } from 'react';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';

// The contract still uses the subpage header and needs its own scroll area.
export default function MaintenanceContractLayout({ children }: { children: ReactNode }) {
  return (
    <PageShell>
      <PageHeader title="Service" />
      <PageBody>{children}</PageBody>
    </PageShell>
  );
}
