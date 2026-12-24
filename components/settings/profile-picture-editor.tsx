'use client';

import { useRef } from 'react';

import {
  ChoosePictureWords,
  ProfilePicture,
  ProfilePictureFrame,
  RemovePictureWords,
} from '@/components/settings/profile-parts';
import { BUTTON_WIDTH, Button } from '@/components/ui/button';
import { FileDropTarget, useFileDrop } from '@/components/ui/file-input';
import { PROFILE_AVATAR_INPUT_ACCEPT } from '@/lib/profile-avatar';
import type { UserProfile } from '@/lib/profile-reference';

/** The picture with the ways to choose another one, by picker or by drop, and to remove it. */
export function ProfilePictureEditor({
  profile,
  error,
  isUploading,
  isRemoving,
  onFiles,
  onRemove,
}: {
  profile: UserProfile;
  error: string | null;
  isUploading: boolean;
  isRemoving: boolean;
  onFiles: (files: File[]) => void;
  onRemove: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const openPicker = () => inputRef.current?.click();
  const busy = isUploading || isRemoving;
  const { over, handlers } = useFileDrop({ onFiles, disabled: busy });
  const hasPicture = profile.avatarPath !== null;

  return (
    <ProfilePictureFrame
      picture={<ProfilePicture profile={profile} />}
      buttons={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={openPicker}
            disabled={isRemoving}
            pending={isUploading}
            className={BUTTON_WIDTH['form-submit']}
          >
            {isUploading ? 'Wird hochgeladen…' : <ChoosePictureWords hasPicture={hasPicture} />}
          </Button>
          {hasPicture && (
            <Button
              type="button"
              variant="outline"
              onClick={onRemove}
              disabled={isUploading}
              pending={isRemoving}
              className={BUTTON_WIDTH['form-submit']}
            >
              {isRemoving ? 'Wird entfernt…' : <RemovePictureWords />}
            </Button>
          )}
          <input
            ref={inputRef}
            type="file"
            accept={PROFILE_AVATAR_INPUT_ACCEPT}
            className="hidden"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              // Choosing the same file again must fire again.
              event.target.value = '';
              if (files.length > 0) onFiles(files);
            }}
          />
        </>
      }
      dropTarget={
        <FileDropTarget words="Bild hierher ziehen oder" over={over} disabled={busy} onChoose={openPicker} />
      }
      error={error}
      drop={handlers}
    />
  );
}
