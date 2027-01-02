'use client';

import { useReducer } from 'react';
import { OwnQualificationRows, OwnTeamNames } from '@/components/mitarbeiter/own-qualification-rows';
import { OwnQualificationSections } from '@/components/mitarbeiter/own-qualification-sections';
import { KeptRecordRegion } from '@/components/shared/kept-record';
import { RegionContent } from '@/components/shared/section';
import { EmptyState } from '@/components/ui/empty-state';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { useBusinessDayRefresh } from '@/hooks/use-business-day-refresh';
import type { OwnQualificationProfile } from '@/lib/qualifications/types';

/** Live, also after a refresh that failed: the last read stays below the notice and the next change reads again. */
export function OwnQualificationOverview({ profile }: { profile: OwnQualificationProfile | null }) {
  const [, renderNewBusinessDay] = useReducer((day: number) => day + 1, 0);
  useBusinessDayRefresh(renderNewBusinessDay);
  const scheduleRefresh = useRealtimeRouterRefresh({
    tables: [
      'teams',
      'team_memberships',
      'organization_capabilities',
      'employee_capabilities',
      'employee_records',
      'profile_signals',
      'organization_members',
      'personnel_access_lifecycles',
      'personnel_onboarding_requirements',
    ],
  });
  useBusinessDayRefresh(scheduleRefresh, 'afterFirstMinute');
  return (
    <KeptRecordRegion>
      <OwnQualificationContent profile={profile} />
    </KeptRecordRegion>
  );
}

function OwnQualificationContent({ profile }: { profile: OwnQualificationProfile | null }) {
  if (!profile) {
    return (
      <RegionContent
        state={{
          kind: 'empty',
          empty: {
            title: 'Noch keine Personalakte',
            reason:
              'Dein Konto ist noch mit keiner Personalakte verknüpft, deshalb fehlen hier Teams und Qualifikationen.',
            nextStep: 'Gib dem Büro Bescheid, es verknüpft sie.',
          },
        }}
      />
    );
  }

  const { teamNames, capabilities } = profile;
  return (
    <OwnQualificationSections
      teams={
        teamNames.length ? (
          <OwnTeamNames names={teamNames} />
        ) : (
          // One line on a phone, as high as the badge row the loading screen reserves.
          <EmptyState size="compact" title="Kein Team." reason="Das Büro teilt die Teams ein." done />
        )
      }
      qualifications={
        capabilities.length ? (
          <OwnQualificationRows capabilities={capabilities} today={getBusinessTodayIso()} />
        ) : (
          <EmptyState
            size="compact"
            title="Noch keine Qualifikationen hinterlegt."
            reason="Für dich ist noch keine Fähigkeit und kein Nachweis eingetragen."
            nextStep="Hast du einen Schein oder eine Schulung, gib dem Büro Bescheid."
          />
        )
      }
    />
  );
}
