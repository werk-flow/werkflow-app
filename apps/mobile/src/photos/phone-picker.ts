import {
  getPendingResultAsync,
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
  UIImagePickerPreferredAssetRepresentationMode,
  type ImagePickerResult,
} from 'expo-image-picker';

type Picture = { uri: string; name: string | undefined };
/** The pictures the person took or chose, none when they went back, or why there are none. */
export type Picked = readonly Picture[] | 'camera_refused' | 'failed';

const picturesOf = ({ assets }: ImagePickerResult): readonly Picture[] =>
  (assets ?? []).map(({ uri, fileName }) => ({ uri, name: fileName ?? undefined }));

/** Opens the camera, after the phone's question whether the app may. The photo store handles conversion. */
export async function takePicture(): Promise<Picked> {
  try {
    if (!(await requestCameraPermissionsAsync()).granted) return 'camera_refused';
    return picturesOf(await launchCameraAsync({ mediaTypes: 'images', quality: 1 }));
  } catch {
    return 'failed';
  }
}

/** Opens the phone's own library picker, which shows the app only what the person chooses. */
export async function choosePictures(limit: number): Promise<Picked> {
  try {
    return picturesOf(
      await launchImageLibraryAsync({
        mediaTypes: 'images',
        allowsMultipleSelection: true,
        selectionLimit: limit,
        // Leave the only JPEG encode to the photo store.
        preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Current,
        quality: 1,
      }),
    );
  } catch {
    return 'failed';
  }
}

// Android keeps a single result for the whole app. Nobody may replace its owner between
// the database check and the native call, even if another editor opens meanwhile.
let active = false;
/** Whether the camera or the picker is open, or what it left is being read. */
export const isPicking = (): boolean => active;
export async function pickForReport(
  pick: (() => Promise<Picked>) | null,
  prepare: () => Promise<boolean>,
  current: () => boolean,
  discard: (uri: string) => Promise<void>,
): Promise<Picked | null> {
  if (active) return null;
  active = true;
  try {
    if (!pick && !(await prepare())) return null;
    if (!current()) return null;
    // The leftover of a report that is gone may be deleted already. That must not keep a new camera shut.
    const pending = await getPendingResultAsync().catch((error: unknown) => {
      if (pick) return null;
      throw error;
    });
    if (!pick && pending && !('assets' in pending)) return 'failed';
    const left = pending && 'assets' in pending ? picturesOf(pending) : [];
    if (!pick) return left;
    // A previous picker's result must never acquire this new draft's identity.
    for (const { uri } of left) await discard(uri);
    if (!current() || !(await prepare()) || !current()) return null;
    return await pick();
  } catch {
    return 'failed';
  } finally {
    active = false;
  }
}
