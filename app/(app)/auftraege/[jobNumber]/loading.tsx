import { OfficeJobLoading } from '@/components/auftraege/job-detail/job-detail-content-intent';
import FieldJobLoading from '@/components/auftraege/work-pack/field-job-loading';

export default function StandaloneJobLoading() {
  return <FieldJobLoading office={<OfficeJobLoading />} />;
}

export function JobDetailLoading() {
  return <FieldJobLoading office={<OfficeJobLoading nested />} />;
}
