'use client';

import 'react-easy-crop/react-easy-crop.css';

import { ImagePlus, Trash2, User } from 'lucide-react';

import { ProfileAvatarCropControls } from '@/components/settings/profile-avatar-crop-controls';
import { PROFILE_AVATAR_CLASS, ProfileAvatarFrame } from '@/components/settings/profile-card-parts';
import { useProfileAvatarUpload } from '@/components/settings/use-profile-avatar-upload';
import { PROFILE_AVATAR_INPUT_ACCEPT } from '@/lib/profile-avatar';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export function ProfileAvatarSection() {
  const {
    profile,
    initials,
    inputRef,
    dialogOpen,
    cropSource,
    crop,
    setCrop,
    zoom,
    setZoom,
    croppedAreaPixels,
    setCroppedAreaPixels,
    isUploading,
    isRemoving,
    resetCropState,
    openFileDialog,
    handleFileChange,
    handleUploadAvatar,
    handleRemoveAvatar,
  } = useProfileAvatarUpload();

  return (
    <>
      <ProfileAvatarCard
        profile={profile}
        initials={initials}
        inputRef={inputRef}
        isUploading={isUploading}
        isRemoving={isRemoving}
        openFileDialog={openFileDialog}
        handleFileChange={handleFileChange}
        handleRemoveAvatar={handleRemoveAvatar}
      />

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            resetCropState();
          }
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
            crop={crop}
            zoom={zoom}
            setCrop={setCrop}
            setZoom={setZoom}
            setCroppedAreaPixels={setCroppedAreaPixels}
          />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={resetCropState} disabled={isUploading}>
              Abbrechen
            </Button>
            <Button
              type="button"
              onClick={handleUploadAvatar}
              pending={isUploading}
              disabled={!croppedAreaPixels}
            >
              {isUploading ? 'Speichert…' : 'Profilbild speichern'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

type AvatarUpload = ReturnType<typeof useProfileAvatarUpload>;

function ProfileAvatarButtons({
  hasAvatar,
  isUploading,
  isRemoving,
  openFileDialog,
  handleRemoveAvatar,
}: Pick<AvatarUpload, 'isUploading' | 'isRemoving' | 'openFileDialog' | 'handleRemoveAvatar'> & {
  hasAvatar: boolean;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Button
        type="button"
        onClick={openFileDialog}
        disabled={isRemoving}
        pending={isUploading}
        className="cursor-pointer"
      >
        {isUploading ? (
          'Wird hochgeladen…'
        ) : (
          <>
            <ImagePlus className="mr-2 size-4" />
            {hasAvatar ? 'Profilbild ändern' : 'Profilbild hochladen'}
          </>
        )}
      </Button>

      {hasAvatar ? (
        <Button
          type="button"
          variant="outline"
          onClick={handleRemoveAvatar}
          disabled={isUploading}
          pending={isRemoving}
        >
          {isRemoving ? (
            'Wird entfernt…'
          ) : (
            <>
              <Trash2 className="mr-2 size-4" />
              Profilbild entfernen
            </>
          )}
        </Button>
      ) : null}
    </div>
  );
}

function ProfileAvatarCard({
  profile,
  initials,
  inputRef,
  isUploading,
  isRemoving,
  openFileDialog,
  handleFileChange,
  handleRemoveAvatar,
}: Pick<
  AvatarUpload,
  | 'profile'
  | 'initials'
  | 'inputRef'
  | 'isUploading'
  | 'isRemoving'
  | 'openFileDialog'
  | 'handleFileChange'
  | 'handleRemoveAvatar'
>) {
  return (
    <ProfileAvatarFrame
      avatar={
        <Avatar className={cn(PROFILE_AVATAR_CLASS, 'ring-1 ring-border')}>
          {profile?.avatarUrl ? (
            <AvatarImage
              src={profile.avatarUrl}
              alt={`Profilbild von ${profile.firstName} ${profile.lastName}`}
            />
          ) : null}
          <AvatarFallback className="bg-muted text-base font-semibold text-muted-foreground">
            {initials || <User className="size-7" />}
          </AvatarFallback>
        </Avatar>
      }
      buttons={
        <ProfileAvatarButtons
          hasAvatar={Boolean(profile?.avatarPath)}
          isUploading={isUploading}
          isRemoving={isRemoving}
          openFileDialog={openFileDialog}
          handleRemoveAvatar={handleRemoveAvatar}
        />
      }
    >
      <input
        ref={inputRef}
        type="file"
        accept={PROFILE_AVATAR_INPUT_ACCEPT}
        className="hidden"
        onChange={handleFileChange}
      />
    </ProfileAvatarFrame>
  );
}
