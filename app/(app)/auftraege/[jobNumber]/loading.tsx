import { JobRecordLoading } from '@/components/auftraege/job-detail/job-record-loading';
import FieldJobLoading from '@/components/auftraege/work-pack/field-job-loading';

export default function StandaloneJobLoading() {
  return <FieldJobLoading office={<JobRecordLoading />} />;
}

export function JobDetailLoading() {
  return <JobRecordLoading nested />;
}
