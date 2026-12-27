import FieldJobLoading from '@/components/auftraege/work-pack/field-job-loading';
import JobDetailLoading from '@/components/auftraege/work-pack/job-detail-loading';
import { JobLoadingByRole } from '@/components/auftraege/work-pack/job-loading-by-role';

export default function StandaloneJobLoading() {
  return <JobLoadingByRole office={<JobDetailLoading />} field={<FieldJobLoading />} />;
}
