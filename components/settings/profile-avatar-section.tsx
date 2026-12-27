'use client';

import 'react-easy-crop/react-easy-crop.css';

import { ProfileAvatarCropControls } from '@/components/settings/profile-avatar-crop-controls';
import { ProfilePictureEditor } from '@/components/settings/profile-picture-editor';
import { useProfileAvatarUpload } from '@/components/settings/use-profile-avatar-upload';
import type { UserProfile } from '@/lib/profile-reference';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';

/** The person's picture with its buttons, and the dialog that crops a new one. */
export function ProfileAvatarSection({ profile }: { profile: UserProfile }) {
  const upload = useProfileAvatarUpload(profile);
  const { cropSource, closeCrop, isUploading } = upload;

  return (
    <>
      <ProfilePictureEditor
        profile={profile}
        error={cropSource ? null : upload.error}
        isUploading={isUploading}
        isRemoving={upload.isRemoving}
        onFiles={upload.chooseFiles}
        onRemove={() => void upload.removeAvatar()}
      />

      {cropSource !== null && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) closeCrop();
          }}
          pending={isUploading}
        >
          {/* The crop area becomes focusable only once the image has loaded. */}
          <DialogContent size="2xl" initialFocus="dialog">
            <DialogHeader>
              <DialogTitle>Profilbild anpassen</DialogTitle>
              <DialogDescription>
                Verschiebe und zoome dein Bild, bis der runde Ausschnitt für dich passt.
              </DialogDescription>
            </DialogHeader>

            <ProfileAvatarCropControls
              cropSource={cropSource}
              crop={upload.crop}
              zoom={upload.zoom}
              setCrop={upload.setCrop}
              setZoom={upload.setZoom}
              setCroppedAreaPixels={upload.setCroppedAreaPixels}
            />
            <ErrorText>{upload.error}</ErrorText>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeCrop} disabled={isUploading}>
                Abbrechen
              </Button>
              <Button
                type="button"
                onClick={() => void upload.uploadAvatar()}
                pending={isUploading}
                disabled={!upload.croppedAreaPixels}
              >
                {isUploading ? 'Speichert…' : 'Profilbild speichern'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
