import { ProjectLoading } from '@/components/auftraege/project-detail/employee-project-loading';
import { OfficeProjectLoading } from '@/components/auftraege/project-detail/office-project-loader';

export default function ProjectDetailLoading() {
  return <ProjectLoading office={<OfficeProjectLoading />} />;
}
