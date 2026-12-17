import type { ReactNode } from 'react';

import { SettingsCardHeading } from '@/components/settings/settings-card-heading';
import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';
import { Card, CardContent, CardFooter } from '@/components/ui/card';

// The layout of Einstellungen → Profil, shared by the page and its skeleton.

export const PROFILE_AVATAR_CLASS = 'size-24';

/** The avatar card: the picture, what it may be, and its buttons. */
export function ProfileAvatarFrame({
  avatar,
  buttons,
  children,
}: {
  avatar: ReactNode;
  buttons: ReactNode;
  /** The card's hidden file input. */
  children?: ReactNode;
}) {
  return (
    <Card>
      <SettingsCardHeading {...SETTINGS_CARDS.avatar} />
      <CardContent className="flex flex-col gap-5 sm:flex-row sm:items-center">
        {avatar}

        <div className="flex-1 space-y-3">
          <p className="text-sm text-muted-foreground">
            Unterstützt werden gängige Bildformate bis 5 MB. Vor dem Speichern kannst du dein Bild zuschneiden
            und heranzoomen.
          </p>

          {buttons}
        </div>

        {children}
      </CardContent>
    </Card>
  );
}

/** The display name's fields and save button, under the card's heading. */
export function DisplayNameBody({ fields, submit }: { fields: ReactNode; submit: ReactNode }) {
  return (
    <>
      <CardContent className="grid gap-4 pb-6 sm:grid-cols-2">{fields}</CardContent>
      <CardFooter className="justify-end border-t">{submit}</CardFooter>
    </>
  );
}
