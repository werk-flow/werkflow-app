'use client';

import { useCallback, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Award, Users } from 'lucide-react';
import { Badge, StatusPill } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { useBusinessDayRefresh } from '@/hooks/use-business-day-refresh';
import { getCapabilityKindLabel, type OwnQualificationProfile } from '@/lib/qualifications/types';
import { formatGermanDate } from '@/lib/utils';

type OwnQualificationCardProps = OwnQualificationProfile['capabilities'][number] & {
  today: string;
};

function OwnQualificationCard({ definition, record, today }: OwnQualificationCardProps) {
  const expired = Boolean(record.validUntil && record.validUntil < today);
  const future = record.validFrom > today;
  return (
    <Card className="gap-2 p-4" data-testid="own-qualification-card" data-capability-name={definition.name}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-medium">{definition.name}</h3>
          <p className="text-xs text-muted-foreground">{getCapabilityKindLabel(definition.kind)}</p>
        </div>
        <StatusPill domain="ownQualification" state={expired ? 'expired' : future ? 'future' : 'valid'}>
          {expired ? 'Abgelaufen' : future ? 'Noch nicht gültig' : 'Gültig'}
        </StatusPill>
      </div>
      <p className="text-sm text-muted-foreground">
        Gültig ab {formatGermanDate(record.validFrom)}
        {record.validUntil ? ' bis ' + formatGermanDate(record.validUntil) : ''}
      </p>
      {definition.kind === 'certification' && (
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge variant="secondary">
            {record.confirmationStatus === 'confirmed' ? 'Intern bestätigt' : 'Intern nicht bestätigt'}
          </Badge>
          <Badge variant="secondary">
            Nachweis:{' '}
            {record.evidenceState === 'received'
              ? 'erhalten'
              : record.evidenceState === 'pending'
                ? 'ausstehend'
                : 'nicht erforderlich'}
          </Badge>
        </div>
      )}
    </Card>
  );
}

export function OwnQualificationOverview({ profile }: { profile: OwnQualificationProfile | null }) {
  const router = useRouter();
  const refreshAtBusinessDayChange = useCallback(() => router.refresh(), [router]);
  useBusinessDayRefresh(refreshAtBusinessDayChange);
  useRealtimeRouterRefresh({
    tables: ['teams', 'team_memberships', 'organization_capabilities', 'employee_capabilities'],
  });
  const today = getBusinessTodayIso();
  if (!profile) {
    return (
      <EmptyState
        title="Noch keine Personalakte"
        reason="Dein Konto ist noch mit keiner Personalakte verknüpft, deshalb fehlen hier Teams und Qualifikationen."
        nextStep="Gib dem Büro Bescheid, es verknüpft sie."
      />
    );
  }

  return (
    <OwnQualificationFrame
      teams={
        profile.teamNames.length === 0 ? (
          // One line on a phone, as high as the badge row the loading screen reserves.
          <EmptyState size="compact" title="Kein Team." reason="Das Büro teilt die Teams ein." done />
        ) : (
          <div className="flex flex-wrap gap-2">
            {profile.teamNames.map((name) => (
              <Badge key={name} variant="secondary">
                {name}
              </Badge>
            ))}
          </div>
        )
      }
      qualifications={
        profile.capabilities.length === 0 ? (
          <EmptyState
            size="compact"
            title="Noch keine Qualifikationen hinterlegt."
            reason="Für dich ist noch keine Fähigkeit und kein Nachweis eingetragen."
            nextStep="Hast du einen Schein oder eine Schulung, gib dem Büro Bescheid."
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {profile.capabilities.map(({ definition, record }) => (
              <OwnQualificationCard key={record.id} definition={definition} record={record} today={today} />
            ))}
          </div>
        )
      }
    />
  );
}

/** The two sections under their headings and the note below them, for the page and its skeleton. */
export function OwnQualificationFrame({
  teams,
  qualifications,
}: Record<'teams' | 'qualifications', ReactNode>) {
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Users className="size-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold">Meine Teams</h2>
        </div>
        {teams}
      </section>

      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Award className="size-4 text-muted-foreground" />
          <h2 className="text-sm font-semibold">Meine Qualifikationen</h2>
        </div>
        {qualifications}
      </section>

      <p className="text-xs text-muted-foreground">
        Die Angaben dienen der internen Planung. Sie sind keine rechtliche Bewertung deiner
        Einsatzberechtigung.
      </p>
    </div>
  );
}
