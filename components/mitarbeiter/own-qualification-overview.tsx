'use client';

import { useCallback, useState } from 'react';
import { OwnQualificationRows, OwnTeamNames } from '@/components/mitarbeiter/own-qualification-rows';
import { OwnQualificationSections } from '@/components/mitarbeiter/own-qualification-sections';
import { ListContentFrame } from '@/components/shared/list-page-frame';
import { EmptyState } from '@/components/ui/empty-state';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { useBusinessDayRefresh } from '@/hooks/use-business-day-refresh';
import type { OwnQualificationProfile } from '@/lib/qualifications/types';

export function OwnQualificationOverview({ profile }: { profile: OwnQualificationProfile | null }) {
  const [today, setToday] = useState(getBusinessTodayIso);
  useBusinessDayRefresh(useCallback(() => setToday(getBusinessTodayIso()), []));
  const scheduleRefresh = useRealtimeRouterRefresh({
    tables: ['teams', 'team_memberships', 'organization_capabilities', 'employee_capabilities'],
  });
  useBusinessDayRefresh(scheduleRefresh, 'afterFirstMinute');
  if (!profile) {
    return (
      <ListContentFrame
        results={{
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
    <ListContentFrame
      results={{
        kind: 'ready',
        content: (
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
                <OwnQualificationRows capabilities={capabilities} today={today} />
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
        ),
      }}
    />
  );
}
