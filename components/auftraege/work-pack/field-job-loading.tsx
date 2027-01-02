import type { ReactNode } from 'react';
import { RoleLoading } from '@/components/organization/organization-context';
import { FieldRecordLoading } from '@/components/shared/field-record-loading';

export default function FieldJobLoading({ office }: { office: ReactNode }) {
  return <RoleLoading office={office} field={<FieldRecordLoading />} />;
}
