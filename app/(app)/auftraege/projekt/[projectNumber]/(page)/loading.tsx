import { EmployeeProjectLoading } from '@/components/auftraege/project-detail/employee-project-loading';
import { OfficeProjectLoading } from '@/components/auftraege/project-detail/office-project-loader';
import { RoleLoading } from '@/components/organization/organization-context';

export default function ProjectDetailLoading() {
  return <RoleLoading office={<OfficeProjectLoading />} field={<EmployeeProjectLoading />} />;
}
