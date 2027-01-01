import {
  getPendingResultAsync,
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
  UIImagePickerPreferredAssetRepresentationMode,
  type ImagePickerResult,
} from 'expo-image-picker';
import type { createReports } from '@/reports/reports';
import { pickerActivity } from '@/photos/picker-activity';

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
export async function pickForReport(
  pick: (() => Promise<Picked>) | null,
  prepare: (folder: boolean) => Promise<boolean>,
  current: () => boolean,
  discard: (uri: string) => Promise<void>,
  picker: ReturnType<typeof createReports>['picker'],
): Promise<Picked | null> {
  if (pickerActivity.open) return null;
  pickerActivity.open = true;
  try {
    if (!current()) return null;
    // A restart during deletion must leave nobody entitled to the old file.
    const ready = pick
      ? await picker.clear().then(
          () => true,
          () => false,
        )
      : await prepare(false);
    if (!ready || !current()) return null;
    // The leftover of a report that is gone may be deleted already. That must not keep a new camera shut.
    const pending = await getPendingResultAsync().catch((error: unknown) => {
      if (pick) return null;
      throw error;
    });
    if (!current()) return null;
    if (!pick && pending && !('assets' in pending)) return 'failed';
    const left = pending && 'assets' in pending ? picturesOf(pending) : [];
    if (!pick) {
      if (pending !== null) return left;
      // A store that does not answer says nothing about the folder. The claim stays for the next opening.
      const emptied = await prepare(true).catch(() => null);
      if (emptied === null || !current()) return null;
      if (!emptied) return [];
      const uri = await picker.recover();
      if (!current()) return null;
      return uri ? [{ uri, name: undefined }] : [];
    }
    // A previous picker's result must never acquire this new draft's identity.
    // A file that stays is still in the folder below, so the picker then opens without a claim.
    for (const { uri } of left) await discard(uri).catch(() => undefined);
    if (!current()) return null;
    const empty = await picker.empty(current).catch(() => false);
    if (!current() || !(await prepare(empty)) || !current()) return null;
    return await pick();
  } catch {
    return 'failed';
  } finally {
    pickerActivity.open = false;
  }
}
