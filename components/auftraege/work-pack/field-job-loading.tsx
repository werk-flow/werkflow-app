import type { ReactNode } from 'react';
import { RoleLoading } from '@/components/organization/organization-context';
import { DetailColumns } from '@/components/shared/detail-columns';
import { fieldRecordLoading } from '@/components/shared/field-record-loading';

const field = fieldRecordLoading((tracks) => <DetailColumns layout="field">{tracks}</DetailColumns>);

export default function FieldJobLoading({ office }: { office: ReactNode }) {
  return <RoleLoading office={office} field={field} />;
}
