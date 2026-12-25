'use client';

import { EMPLOYMENT_TYPE_LABELS, type EmploymentCondition } from '@/lib/personnel/types';
import { VersionListItem, type VersionRowProps } from './version-list-item';

function formatNumber(value: number): string {
  return value.toLocaleString('de-DE', { maximumFractionDigits: 2 });
}

export function EmploymentConditionListItem({
  condition,
  ...row
}: VersionRowProps & { condition: EmploymentCondition }) {
  const details = [
    condition.weeklyHours !== null && `${formatNumber(condition.weeklyHours)} Std./Woche`,
    condition.vacationDaysPerYear !== null &&
      `${formatNumber(condition.vacationDaysPerYear)} Urlaubstage/Jahr`,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <VersionListItem
      {...row}
      version={condition}
      subject="Kondition vom"
      title={EMPLOYMENT_TYPE_LABELS[condition.employmentType]}
      details={details}
    />
  );
}
