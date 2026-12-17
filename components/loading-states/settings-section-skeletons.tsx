import type { ReactElement } from 'react';
import { ImagePlus } from 'lucide-react';

import { AccountSecurityCard, AccountSecurityPanel } from '@/components/settings/account-security-parts';
import { MaintenanceLookaheadBody, VisibleColumnsBody } from '@/components/settings/jobs-projects-parts';
import { NoExportsYet, StartExportFrame } from '@/components/settings/organization-export/export-parts';
import {
  DangerZoneFrame,
  OrganizationDetailsFrame,
  OrganizationGeneralBody,
} from '@/components/settings/organization-parts';
import {
  DisplayNameBody,
  PROFILE_AVATAR_CLASS,
  ProfileAvatarFrame,
} from '@/components/settings/profile-card-parts';
import { SettingsCardHeading } from '@/components/settings/settings-card-heading';
import { AI_NOT_RELEASED, SETTINGS_CARDS, SETTINGS_FIELDS } from '@/components/settings/settings-card-texts';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { SettingsCheckboxSkeleton, SettingsFieldSkeleton } from './settings-card-skeleton';

// The settings sections while they load. Each is built from its page's own
// layout parts and fixed words, with a placeholder where data or a control
// comes, so a card that changes changes its skeleton with it.

export function ProfileSettingsSkeleton(): ReactElement {
  return (
    <>
      <ProfileAvatarFrame
        avatar={<Skeleton className={cn(PROFILE_AVATAR_CLASS, 'rounded-full')} />}
        buttons={
          <ButtonSkeleton className="w-full sm:w-fit">
            <ImagePlus className="mr-2 size-4" />
            Profilbild hochladen
          </ButtonSkeleton>
        }
      />
      <Card>
        <SettingsCardHeading {...SETTINGS_CARDS.displayName} />
        <div>
          <DisplayNameBody
            fields={
              <>
                <SettingsFieldSkeleton {...SETTINGS_FIELDS.firstName} />
                <SettingsFieldSkeleton {...SETTINGS_FIELDS.lastName} />
              </>
            }
            submit={<ButtonSkeleton>Profil speichern</ButtonSkeleton>}
          />
        </div>
      </Card>
    </>
  );
}

export function AccountSecuritySkeleton({ email }: { email: string | undefined }): ReactElement {
  return (
    <>
      <AccountSecurityCard card="email">
        <AccountSecurityPanel
          card="email"
          value={email ?? '—'}
          action={<ButtonSkeleton>E-Mail-Adresse ändern</ButtonSkeleton>}
        />
      </AccountSecurityCard>
      <AccountSecurityCard card="password">
        <AccountSecurityPanel
          card="password"
          value="Passwort aktualisieren"
          action={<ButtonSkeleton>Passwort ändern</ButtonSkeleton>}
        />
      </AccountSecurityCard>
    </>
  );
}

export function JobsProjectsSettingsSkeleton({
  organizationName,
  canEdit,
}: {
  organizationName: string;
  canEdit: boolean;
}): ReactElement {
  return (
    <>
      <Card>
        <SettingsCardHeading {...SETTINGS_CARDS.jobColumns} />
        <div>
          <VisibleColumnsBody
            organizationName={organizationName}
            checkboxOf={() => <SettingsCheckboxSkeleton />}
            submit={<ButtonSkeleton>Ansicht speichern</ButtonSkeleton>}
          />
        </div>
      </Card>
      {canEdit && (
        <Card>
          <SettingsCardHeading {...SETTINGS_CARDS.maintenanceLookahead} />
          <div>
            <MaintenanceLookaheadBody submit={<ButtonSkeleton>Wartungsvorlauf speichern</ButtonSkeleton>}>
              <SettingsFieldSkeleton {...SETTINGS_FIELDS.maintenanceLookahead} />
            </MaintenanceLookaheadBody>
          </div>
        </Card>
      )}
    </>
  );
}

const DETAIL = <Skeleton className="h-5 w-32" />;

export function OrganizationSettingsSkeleton({ canEdit }: { canEdit: boolean }): ReactElement {
  return (
    <>
      <OrganizationDetailsFrame role={DETAIL} createdAt={DETAIL} members={DETAIL} />
      <Card>
        <SettingsCardHeading {...SETTINGS_CARDS.organizationGeneral} />
        <div>
          <OrganizationGeneralBody
            fields={
              <>
                <SettingsFieldSkeleton {...SETTINGS_FIELDS.organizationName} />
                <SettingsFieldSkeleton {...SETTINGS_FIELDS.organizationCode} />
              </>
            }
            canEdit={canEdit}
            submit={<ButtonSkeleton>Organisation speichern</ButtonSkeleton>}
          />
        </div>
      </Card>
      {canEdit && (
        <Card>
          <SettingsCardHeading {...SETTINGS_CARDS.ai} />
          <CardContent>
            {/* Whether WerkFlow KI is released comes with the data; its usual line gives the height. */}
            <Skeleton className="text-sm">
              <span className="invisible">{AI_NOT_RELEASED}</span>
            </Skeleton>
          </CardContent>
        </Card>
      )}
      <DangerZoneFrame canEdit={canEdit}>
        <Skeleton className="h-8 w-full" />
      </DangerZoneFrame>
    </>
  );
}

export function OrganizationExportSkeleton(): ReactElement {
  return (
    <>
      <StartExportFrame>
        <ButtonSkeleton>Export starten</ButtonSkeleton>
      </StartExportFrame>
      <EmptyRegionSkeleton>
        <NoExportsYet />
      </EmptyRegionSkeleton>
    </>
  );
}

/** A region that is usually empty: its hidden empty state gives the height, and the placeholder claims nothing. */
export function EmptyRegionSkeleton({
  children,
  className,
}: {
  children: ReactElement;
  className?: string;
}): ReactElement {
  return (
    <div className="relative">
      <div className="invisible">{children}</div>
      <div className={cn('absolute inset-0 flex flex-col items-center justify-center gap-3', className)}>
        <Skeleton className="size-12 rounded-full" />
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
    </div>
  );
}
