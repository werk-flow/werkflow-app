import { ImagePlus, Trash2, User } from 'lucide-react';
import type { ReactNode } from 'react';

import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';
import { SettingsNote } from '@/components/settings/settings-note';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { BUTTON_WIDTH } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { ErrorText } from '@/components/ui/error-text';
import type { FileDropHandlers } from '@/components/ui/file-input';
import { Skeleton } from '@/components/ui/skeleton';
import type { UserProfile } from '@/lib/profile-reference';

// Einstellungen → Profil: what the page and its loading screen share.

export const PICTURE_GROUP = { id: 'profilbild', ...SETTINGS_CARDS.avatar } as const;
export const NAME_GROUP = { id: 'anzeigename', ...SETTINGS_CARDS.displayName } as const;
export const NAME_SUBMIT = { label: 'Profil speichern' } as const;

const PICTURE_NOTE =
  'Unterstützt werden gängige Bildformate bis 5 MB. Vor dem Speichern kannst du dein Bild zuschneiden und heranzoomen.';

/** The words of the button that opens the picker. */
export function ChoosePictureWords({ hasPicture }: { hasPicture: boolean }) {
  return (
    <>
      <ImagePlus aria-hidden="true" className="size-4" />
      {hasPicture ? 'Profilbild ändern' : 'Profilbild hochladen'}
    </>
  );
}

export function RemovePictureWords() {
  return (
    <>
      <Trash2 aria-hidden="true" className="size-4" />
      Profilbild entfernen
    </>
  );
}

export function ProfilePicture({
  profile: { avatarUrl, firstName, lastName },
}: {
  profile: Pick<UserProfile, 'avatarUrl' | 'firstName' | 'lastName'>;
}) {
  const initials = `${firstName?.[0] ?? ''}${lastName?.[0] ?? ''}`.trim();
  return (
    <Avatar className="size-24 ring-1 ring-border">
      {avatarUrl && (
        <AvatarImage
          src={avatarUrl}
          alt={`Profilbild von ${[firstName, lastName].filter(Boolean).join(' ').trim() || 'Benutzerkonto'}`}
        />
      )}
      <AvatarFallback className="bg-muted text-base font-semibold text-muted-foreground">
        {initials || <User className="size-7" />}
      </AvatarFallback>
    </Avatar>
  );
}

/** The picture beside what it may be and its buttons; on a phone above them. A file may be dropped anywhere on it. */
export function ProfilePictureFrame({
  picture,
  buttons,
  dropTarget,
  error,
  drop,
}: {
  picture: ReactNode;
  buttons: ReactNode;
  dropTarget: ReactNode;
  error?: string | null;
  drop?: FileDropHandlers;
}) {
  return (
    <div className="flex flex-col gap-4 sm:gap-x-6 md:flex-row md:items-center" {...drop}>
      {picture}
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <SettingsNote text={PICTURE_NOTE} />
        <div className="flex flex-col flex-wrap gap-2 md:flex-row">{buttons}</div>
        {dropTarget}
        <ErrorText>{error}</ErrorText>
      </div>
    </div>
  );
}

/** The picture group while the profile loads. The shell often knows already whether there is a picture. */
export function ProfilePicturePlaceholder({ hasPicture }: { hasPicture: boolean }) {
  return (
    <ProfilePictureFrame
      picture={<Skeleton className="size-24 rounded-full" />}
      buttons={
        <>
          <ButtonSkeleton variant="outline" className={BUTTON_WIDTH['form-submit']}>
            <ChoosePictureWords hasPicture={hasPicture} />
          </ButtonSkeleton>
          {hasPicture && (
            <ButtonSkeleton variant="outline" className={BUTTON_WIDTH['form-submit']}>
              <RemovePictureWords />
            </ButtonSkeleton>
          )}
        </>
      }
      dropTarget={<Skeleton className="hidden h-18 rounded-lg md:block" />}
    />
  );
}
