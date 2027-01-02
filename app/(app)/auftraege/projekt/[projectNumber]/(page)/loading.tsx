import { OfficeProjectLoading } from '@/components/auftraege/job-detail/job-detail-content-intent';
import { ProjectLoading } from '@/components/auftraege/project-detail/employee-project-loading';

export default function ProjectDetailLoading() {
  return <ProjectLoading office={<OfficeProjectLoading />} />;
}
