import { ApprovalSections } from '@/components/zeiterfassung/approval-sections';
import { BannerProvider } from '@/components/ui/banner';
import { mountFixture } from '../mount-fixture';

mountFixture(
  <BannerProvider>
    <main>
      <h1>Komponentenverträge</h1>
      <ApprovalSections
        organizationId="contract-organization"
        userId="contract-admin"
        canApproveLeave
        canApproveTime={Boolean(window.holdApprovalDownloads)}
        isAdmin={false}
        currentUserRole="employee"
      />
    </main>
  </BannerProvider>,
);
