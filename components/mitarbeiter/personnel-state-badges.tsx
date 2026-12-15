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
    <StatusPill domain="employment" state={state} size="sm">
      {EMPLOYMENT_STATE_LABELS[state]}
    </StatusPill>
  );
}

export function AccessStateBadge({ state }: { state: AccessState }) {
  return (
    <StatusPill domain="access" state={state} size="sm">
      {ACCESS_STATE_LABELS[state]}
    </StatusPill>
  );
}
