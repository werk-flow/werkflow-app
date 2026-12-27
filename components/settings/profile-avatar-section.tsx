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
import { SectionError } from '@/components/ui/section-error';
import { useUserProfile } from '@/components/user/user-profile-context';
import { ErrorText } from '@/components/ui/error-text';

/** The person's picture with its buttons, and the dialog that crops a new one. */
export function ProfileAvatarSection({ profile }: { profile: UserProfile }) {
  const upload = useProfileAvatarUpload(profile);
  const { mountCrop, cropOpen, cropSource, closeCrop, isUploading, retryCleanup } = upload;
  const pending = isUploading || upload.isCleaning;
  const { readFailed, refreshProfile } = useUserProfile();
  const cleanup = retryCleanup && (
    <SectionError
      title="Das ungespeicherte Bild konnte nicht gelöscht werden"
      onRetry={retryCleanup}
      retryPending={upload.isCleaning}
    >
      Versuch noch einmal, die hochgeladene Datei zu löschen.
    </SectionError>
  );

  return (
    <>
      {!cropOpen && cleanup ? (
        cleanup
      ) : (
        <ProfilePictureEditor
          profile={profile}
          error={cropOpen ? null : upload.error}
          isUploading={isUploading}
          isRemoving={upload.isRemoving}
          onFiles={upload.chooseFiles}
          onRemove={() => void upload.removeAvatar()}
        />
      )}

      {cropOpen && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) closeCrop();
          }}
          pending={pending}
        >
          {/* The crop area becomes focusable only once the image has loaded. */}
          <DialogContent size="2xl" initialFocus="dialog">
            <DialogHeader>
              <DialogTitle>Profilbild anpassen</DialogTitle>
              <DialogDescription>
                Verschiebe und zoome dein Bild, bis der runde Ausschnitt für dich passt.
              </DialogDescription>
            </DialogHeader>

            <div ref={mountCrop}>
              <ProfileAvatarCropControls
                cropSource={cropSource}
                crop={upload.crop}
                zoom={upload.zoom}
                setCrop={upload.setCrop}
                setZoom={upload.setZoom}
                setCroppedAreaPixels={upload.setCroppedAreaPixels}
              />
            </div>
            {readFailed ? (
              <SectionError title="Dein Profilbild konnte nicht geladen werden" onRetry={refreshProfile}>
                Dein Ausschnitt bleibt erhalten.
              </SectionError>
            ) : (
              (cleanup ?? <ErrorText>{upload.error}</ErrorText>)
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeCrop} disabled={pending}>
                Abbrechen
              </Button>
              <Button
                type="button"
                onClick={() => void upload.uploadAvatar()}
                pending={isUploading}
                disabled={readFailed || !!retryCleanup || !upload.croppedAreaPixels}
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
