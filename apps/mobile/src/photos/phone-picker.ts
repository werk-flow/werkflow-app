import {
  getPendingResultAsync,
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
  UIImagePickerPreferredAssetRepresentationMode,
  type ImagePickerResult,
} from 'expo-image-picker';
import { Platform } from 'react-native';

export type Picture = { uri: string; name: string | undefined };
/** The pictures the person took or chose, none when they went back, or why there are none. */
export type Picked = readonly Picture[] | 'camera_refused' | 'failed';

/** Near to what the camera made. The office opens a JPEG on every computer, and an iPhone's own HEIC on few. */
const JPEG_QUALITY = 0.9;

const picturesOf = ({ assets }: ImagePickerResult): readonly Picture[] =>
  (assets ?? []).map(({ uri, fileName }) => ({ uri, name: fileName ?? undefined }));

/** Opens the camera, after the phone's question whether the app may. Android's own camera app writes the file, which stays as it is. */
export async function takePicture(): Promise<Picked> {
  try {
    if (!(await requestCameraPermissionsAsync()).granted) return 'camera_refused';
    return picturesOf(
      await launchCameraAsync({ mediaTypes: 'images', quality: Platform.OS === 'ios' ? JPEG_QUALITY : 1 }),
    );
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
        // iOS then hands over a JPEG by itself. Android's library is asked for one with the quality.
        preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Compatible,
        quality: Platform.OS === 'ios' ? 1 : JPEG_QUALITY,
      }),
    );
  } catch {
    return 'failed';
  }
}

/** The pictures of a camera or a library that was open when Android ended the app. */
export async function picturesLeft(): Promise<readonly Picture[]> {
  const left = await getPendingResultAsync().catch(() => null);
  return left && 'assets' in left ? picturesOf(left) : [];
}
