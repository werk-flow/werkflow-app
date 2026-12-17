import type { ReactNode } from 'react';

import { SettingsCardHeading } from '@/components/settings/settings-card-heading';
import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';
import { Card, CardContent, CardFooter } from '@/components/ui/card';

// The layout of Einstellungen → Organisation, shared by the page and its skeleton.

export const ORGANIZATION_DETAIL_CLASS = 'text-sm text-muted-foreground';

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium text-foreground">{label}</p>
      {children}
    </div>
  );
}

/** The organization's details at a glance, one labelled value each. */
export function OrganizationDetailsFrame({
  role,
  createdAt,
  members,
}: Record<'role' | 'createdAt' | 'members', ReactNode>) {
  return (
    <Card>
      <SettingsCardHeading {...SETTINGS_CARDS.organizationDetails} />
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <Detail label="Deine Rolle">{role}</Detail>
        <Detail label="Erstellt am">{createdAt}</Detail>
        <Detail label="Mitglieder">{members}</Detail>
      </CardContent>
    </Card>
  );
}

/** The name, the code and the save button, under the card's heading. */
export function OrganizationGeneralBody({
  fields,
  canEdit,
  submit,
}: {
  fields: ReactNode;
  canEdit: boolean;
  submit: ReactNode;
}) {
  return (
    <>
      <CardContent className="space-y-4 pb-8">{fields}</CardContent>
      <CardFooter className="flex flex-col items-start gap-3 border-t sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {canEdit
            ? 'Änderungen wirken sich direkt auf alle Mitglieder dieser Organisation aus.'
            : 'Du kannst diese Daten einsehen, aber nur der Admin kann sie ändern.'}
        </p>
        {submit}
      </CardFooter>
    </>
  );
}

/** The danger zone around the deletion's button. */
export function DangerZoneFrame({ canEdit, children }: { canEdit: boolean; children: ReactNode }) {
  return (
    <Card className="border-destructive-line">
      <SettingsCardHeading {...SETTINGS_CARDS.dangerZone} />
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Diese Aktion sollte nur genutzt werden, wenn die Organisation wirklich nicht mehr benötigt wird.
        </p>
        {children}
        {!canEdit ? (
          <p className="text-sm text-muted-foreground">Nur Admins können die Organisation löschen.</p>
        ) : null}
      </CardContent>
    </Card>
  );
}
