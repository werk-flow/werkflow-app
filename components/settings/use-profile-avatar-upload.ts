'use client';

import { type Area } from 'react-easy-crop';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { createCroppedAvatarBlob } from '@/components/settings/profile-avatar-crop';
import { useBanner } from '@/components/ui/banner';
import { useUserProfile } from '@/components/user/user-profile-context';
import type { UserProfile } from '@/lib/profile-reference';
import { usePendingTask } from '@/hooks/use-server-action';
import {
  PROFILE_AVATAR_ALLOWED_MIME_TYPES,
  PROFILE_AVATAR_BUCKET,
  PROFILE_AVATAR_MAX_FILE_SIZE_BYTES,
} from '@/lib/profile-avatar';
import { removeProfileAvatar, updateProfileAvatar } from '@/lib/settings/actions';
import { createSupabaseBrowserClient } from '@/lib/supabase/client';

const PROCESSING_FAILED = 'Das Profilbild konnte nicht verarbeitet werden.';
const REMOVAL_FAILED = 'Das Profilbild konnte nicht entfernt werden.';

/** The sentence for files the upload refuses, or null when it takes the one file. */
function avatarFileProblem(files: readonly File[]): string | null {
  const [file] = files;
  if (!file || files.length > 1) return 'Bitte wähle nur ein Bild aus.';
  if (!PROFILE_AVATAR_ALLOWED_MIME_TYPES.some((mimeType) => mimeType === file.type)) {
    return 'Bitte wähle eine gültige Bilddatei aus.';
  }
  if (file.size > PROFILE_AVATAR_MAX_FILE_SIZE_BYTES) {
    return 'Das Profilbild darf maximal 5 MB groß sein.';
  }
  return null;
}

/**
 * Uploads the cropped image, saves it as the profile picture and drops the upload when the save fails.
 * Returns the sentence of a failure, or null once the picture is saved.
 */
async function uploadCroppedAvatar({
  supabase,
  profile,
  cropSource,
  croppedAreaPixels,
}: {
  supabase: ReturnType<typeof createSupabaseBrowserClient>;
  profile: UserProfile;
  cropSource: string;
  croppedAreaPixels: Area;
}): Promise<string | null> {
  const nextAvatarPath = `${profile.id}/${Date.now()}-${crypto.randomUUID()}.jpg`;
  try {
    const croppedBlob = await createCroppedAvatarBlob(cropSource, croppedAreaPixels);

    const { error: uploadError } = await supabase.storage
      .from(PROFILE_AVATAR_BUCKET)
      .upload(nextAvatarPath, croppedBlob, {
        contentType: 'image/jpeg',
        cacheControl: '3600',
      });
    if (uploadError) return 'Das Profilbild konnte nicht hochgeladen werden.';

    const result = await updateProfileAvatar({
      avatarPath: nextAvatarPath,
      previousAvatarPath: profile.avatarPath,
    });
    if (result.success) return null;

    await supabase.storage.from(PROFILE_AVATAR_BUCKET).remove([nextAvatarPath]);
    return 'Das Profilbild konnte nicht gespeichert werden.';
  } catch {
    return PROCESSING_FAILED;
  }
}

/** The picture opened in the crop dialog, with its section and zoom. Its object URL lives as long as it is open. */
function useAvatarCrop() {
  const [cropSource, setCropSource] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);

  useEffect(() => {
    return () => {
      if (cropSource) URL.revokeObjectURL(cropSource);
    };
  }, [cropSource]);

  const openCrop = useCallback((file: File | null) => {
    setCropSource(file && URL.createObjectURL(file));
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);
  }, []);

  return { cropSource, crop, setCrop, zoom, setZoom, croppedAreaPixels, setCroppedAreaPixels, openCrop };
}

/** File selection, crop state, upload and removal of the signed-in user's profile picture. */
export function useProfileAvatarUpload(profile: UserProfile) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const { refreshProfile } = useUserProfile();
  const { showBanner } = useBanner();
  const { openCrop, ...cropping } = useAvatarCrop();
  const { cropSource, croppedAreaPixels } = cropping;
  /** What went wrong last. It shows in the crop dialog while that is open, beside the buttons otherwise. */
  const [error, setError] = useState<string | null>(null);
  const { run: runUpload, isPending: isUploading } = usePendingTask();
  const { run: runRemove, isPending: isRemoving } = usePendingTask();

  /** Takes the files of the picker or of a drop; the one it accepts opens in the crop dialog. */
  function chooseFiles(files: readonly File[]) {
    const problem = avatarFileProblem(files);
    setError(problem);
    if (problem === null) openCrop(files[0] ?? null);
  }

  function closeCrop() {
    openCrop(null);
    setError(null);
  }

  async function uploadAvatar() {
    if (!cropSource || !croppedAreaPixels) {
      setError('Das Profilbild konnte nicht vorbereitet werden.');
      return;
    }
    setError(null);
    await runUpload(async () => {
      const failure = await uploadCroppedAvatar({ supabase, profile, cropSource, croppedAreaPixels });
      if (failure !== null) {
        setError(failure);
        return;
      }
      // The action's response renders the route; the profile context reads its own copy.
      await refreshProfile();
      closeCrop();
      showBanner({ message: 'Dein Profilbild wurde aktualisiert.', variant: 'success' });
    });
  }

  async function removeAvatar() {
    setError(null);
    await runRemove(async () => {
      const result = await removeProfileAvatar().catch(() => ({ success: false }));
      if (!result.success) {
        setError(REMOVAL_FAILED);
        return;
      }
      await refreshProfile();
      showBanner({ message: 'Dein Profilbild wurde entfernt.', variant: 'success' });
    });
  }

  return {
    ...cropping,
    error,
    isUploading,
    isRemoving,
    chooseFiles,
    closeCrop,
    uploadAvatar,
    removeAvatar,
  };
}
