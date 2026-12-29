import { JobDetailLoading } from '@/app/(app)/auftraege/[jobNumber]/loading';
import FieldJobLoading from '@/components/auftraege/work-pack/field-job-loading';

const office = <JobDetailLoading />;

export default function NestedJobLoading() {
  return <FieldJobLoading office={office} />;
}
