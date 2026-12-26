'use client';
import { customerNumberSkeleton } from '@/components/settings/customer-numbers';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import { accountingSections, group, prompt, submit } from '@/components/settings/accounting-fields';
import { useSettingsHeader } from '@/components/settings/use-settings-header';

export function AccountingSettingsSkeleton() {
  const header = useSettingsHeader('buchhaltung');
  return (
    <FormGroupsLayout
      header={header}
      primary={group.id}
      groups={[
        {
          ...group,
          description: prompt,
          state: { kind: 'loading', sections: accountingSections(null), submit },
        },
        customerNumberSkeleton,
      ]}
    />
  );
}
