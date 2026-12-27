import FieldJobLoading from '@/components/auftraege/work-pack/field-job-loading';
import JobDetailLoading from '@/components/auftraege/work-pack/job-detail-loading';

export default function StandaloneJobLoading() {
  return <FieldJobLoading office={<JobDetailLoading />} />;
}
