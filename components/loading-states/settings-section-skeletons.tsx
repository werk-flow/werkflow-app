import type { ReactElement } from 'react';
import { ImagePlus } from 'lucide-react';

import { useOrganization } from '@/components/organization/organization-context';
import {
  ACCOUNT_DELETION_BUTTONS,
  ADMIN_DELETES_ORGANIZATION_FIRST,
  AccountDeletionFacts,
  AccountDeletionFrame,
  AdminAccountDeletionNote,
} from '@/components/settings/account-deletion-parts';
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
import { AI_SWITCH_NOTES, AiSwitchFrame } from '@/components/settings/ai-switch-frame';
import {
  AI_NOT_RELEASED,
  ORGANIZATION_MEMORY_LINK,
  SETTINGS_CARDS,
  SETTINGS_FIELDS,
} from '@/components/settings/settings-card-texts';
import { NO_WHOLESALERS } from '@/components/settings/no-wholesalers';
import {
  WHOLESALER_ACCESS_FLAG_TEXT,
  WholesalerAccessFlagRow,
  WholesalerAccessFlagsFrame,
} from '@/components/settings/wholesaler-connection-flags';
import {
  secretsNote,
  WHOLESALER_CONNECTION_FIELDS,
  WHOLESALER_CONNECTION_STATE,
  WholesalerConnectionBody,
  WholesalerConnectionFrame,
} from '@/components/settings/wholesaler-connection-parts';
import { StatusPill } from '@/components/ui/badge';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { useKiReleased } from './ki-release';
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

export function AccountSecuritySkeleton({
  email,
  canEdit,
}: {
  email: string | undefined;
  canEdit: boolean;
}): ReactElement {
  const { activeOrg } = useOrganization();
  const organizationName = activeOrg?.name ?? 'der aktiven Organisation';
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
      <AccountDeletionFrame>
        {canEdit ? (
          <>
            <AdminAccountDeletionNote organizationName={organizationName} />
            <TextSkeleton text={ADMIN_DELETES_ORGANIZATION_FIRST} />
            <ButtonSkeleton>{ACCOUNT_DELETION_BUTTONS.organization}</ButtonSkeleton>
          </>
        ) : (
          <>
            <AccountDeletionFacts organizationName={organizationName} />
            <ButtonSkeleton>{ACCOUNT_DELETION_BUTTONS.request}</ButtonSkeleton>
          </>
        )}
      </AccountDeletionFrame>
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
      <OrganizationAiSkeleton canEdit={canEdit} />
      <DangerZoneFrame canEdit={canEdit}>
        <Skeleton className="h-8 w-full" />
      </DangerZoneFrame>
    </>
  );
}

/**
 * The page's WerkFlow KI parts. The Admin's card holds the line of an organization without
 * WerkFlow KI, or where it is released the switch with the note it has when on; Admin and Büro
 * of a released organization also get the link to what WerkFlow KI knows.
 */
function OrganizationAiSkeleton({ canEdit }: { canEdit: boolean }): ReactElement {
  const released = useKiReleased();
  return (
    <>
      {canEdit && (
        <Card>
          <SettingsCardHeading {...SETTINGS_CARDS.ai} />
          <CardContent>
            {released ? (
              <div className="space-y-2">
                <AiSwitchFrame
                  checkbox={<SettingsCheckboxSkeleton />}
                  note={<TextSkeleton text={AI_SWITCH_NOTES.on} />}
                />
              </div>
            ) : (
              <TextSkeleton text={AI_NOT_RELEASED} />
            )}
          </CardContent>
        </Card>
      )}
      {/* Inline, as the page's link is, so the column's spacing treats both alike. */}
      {released && <InlineTextSkeleton text={ORGANIZATION_MEMORY_LINK} />}
    </>
  );
}

function TextSkeleton({ text }: { text: string }): ReactElement {
  return (
    <Skeleton className="text-sm">
      <span className="invisible">{text}</span>
    </Skeleton>
  );
}

/** A wholesaler's name while it loads: the length of an ordinary one. */
const WHOLESALER_NAME = 'Großhandel Mustermann';

/**
 * The „Großhändler“ section: one card or row per wholesaler this deployment offers
 * (next.config.ts); where it offers none, the page's empty state. A card shows a login not
 * yet set up, in a deployment that can store secrets.
 */
export function WholesalerSettingsSkeleton({ canEdit }: { canEdit: boolean }): ReactElement {
  const passwordFields = [...(process.env.WERKFLOW_WHOLESALER_PASSWORD_FIELDS ?? '')].map(
    (flag) => flag === '1',
  );
  if (passwordFields.length === 0) return <NoWholesalersSkeleton />;
  if (!canEdit)
    return (
      <WholesalerAccessFlagsFrame>
        {passwordFields.map((_, index) => (
          <WholesalerAccessFlagRow
            key={index}
            name={<InlineTextSkeleton text={WHOLESALER_NAME} />}
            pill={<AccessPillSkeleton text={WHOLESALER_ACCESS_FLAG_TEXT.no} />}
          />
        ))}
      </WholesalerAccessFlagsFrame>
    );
  return (
    <div className="space-y-6">
      {passwordFields.map((passwordNeeded, index) => (
        <WholesalerConnectionFrame
          key={index}
          title={
            <>
              <InlineTextSkeleton text={WHOLESALER_NAME} />
              <AccessPillSkeleton text={WHOLESALER_CONNECTION_STATE.missing} />
            </>
          }
          description={<InlineTextSkeleton text={secretsNote(passwordNeeded)} />}
        >
          {/* In place of the page's form, so the card's gap falls once, as there. */}
          <div>
            <WholesalerConnectionBody
              fields={
                <>
                  <SettingsFieldSkeleton
                    {...WHOLESALER_CONNECTION_FIELDS.supplier}
                    className="sm:col-span-2"
                  />
                  <SettingsFieldSkeleton {...WHOLESALER_CONNECTION_FIELDS.userName} />
                  <SettingsFieldSkeleton {...WHOLESALER_CONNECTION_FIELDS.customerNumber} />
                  {passwordNeeded && <SettingsFieldSkeleton {...WHOLESALER_CONNECTION_FIELDS.password} />}
                  <SettingsFieldSkeleton {...WHOLESALER_CONNECTION_FIELDS.clientSecret} />
                </>
              }
              footer={<ButtonSkeleton>Zugang speichern</ButtonSkeleton>}
            />
          </div>
        </WholesalerConnectionFrame>
      ))}
    </div>
  );
}

/** Words inside a line of text, unseen, so the placeholder breaks as they do. */
function InlineTextSkeleton({ text }: { text: string }): ReactElement {
  return (
    <span {...skeletonProps()}>
      <span className="invisible">{text}</span>
    </span>
  );
}

/** The access pill itself, unseen, so the placeholder has its glyph, weight and padding. */
function AccessPillSkeleton({ text }: { text: string }): ReactElement {
  return (
    <span {...skeletonProps('flex w-fit shrink-0 rounded-sm')}>
      <span className="invisible flex">
        <StatusPill domain="wholesalerAccess" state="missing">
          {text}
        </StatusPill>
      </span>
    </span>
  );
}

/** The empty state's place, in its layout (components/ui/empty-state.tsx) and with its words. */
function NoWholesalersSkeleton(): ReactElement {
  return (
    <div className="flex flex-col items-start gap-1.5 py-4 wrap-anywhere">
      <TextSkeleton text={NO_WHOLESALERS.title} />
      <Skeleton className="max-w-md text-action">
        <span className="invisible">{`${NO_WHOLESALERS.reason} ${NO_WHOLESALERS.nextStep}`}</span>
      </Skeleton>
    </div>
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
