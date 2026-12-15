'use client';

import { StatusPill } from '@/components/ui/badge';
import {
  ACCESS_STATE_LABELS,
  EMPLOYMENT_STATE_LABELS,
  type AccessState,
  type EmploymentState,
} from '@/lib/personnel/types';

export function EmploymentStateBadge({ state }: { state: EmploymentState }) {
  return (
    <StatusPill domain="employment" state={state}>
      {EMPLOYMENT_STATE_LABELS[state]}
    </StatusPill>
  );
}

export function AccessStateBadge({ state }: { state: AccessState }) {
  return (
    <StatusPill domain="systemAccess" state={state}>
      {ACCESS_STATE_LABELS[state]}
    </StatusPill>
  );
}
