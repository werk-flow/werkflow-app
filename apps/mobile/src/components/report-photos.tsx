import { StyleSheet, View } from 'react-native';
import { SEND_AGAIN } from '@/clock-messages';
import { confirmDeletion } from '@/components/questions';
import { Banner } from '@/components/ui/banner';
import { PhotoGrid, PhotoTile } from '@/components/ui/photo-tile';
import { photoUri } from '@/photos/phone-photo-files';
import {
  NO_PREVIEW,
  PHOTO_MARKS,
  photoName,
  photoStopped,
  removePhotoLabel,
  removePhotoQuestion,
} from '@/report-messages';
import type { ReportPhoto } from '@/reports/report-store';
import { removeReportPhoto, retryReportPhoto } from '@/session/phone-session';

const MARKS = {
  registered: { symbol: 'cloud-check', role: 'foreground', label: PHOTO_MARKS.registered },
  stopped: { symbol: 'circle-x', role: 'destructive', label: PHOTO_MARKS.stopped },
} as const;
const markOf = (state: string) => (state === 'registered' || state === 'stopped' ? MARKS[state] : null);

/** The photos of a report as tiles. One that stopped says why, and goes again or is taken out. */
export function ReportPhotos({ photos, editable }: { photos: readonly ReportPhoto[]; editable: boolean }) {
  const remove = async (position: number, { documentId, state }: ReportPhoto) => {
    if (await confirmDeletion(removePhotoQuestion(position, state === 'registered')))
      await removeReportPhoto(documentId);
  };
  if (photos.length === 0) return null;
  return (
    <View style={styles.photos}>
      {photos.map(({ documentId, state, reason }, index) =>
        editable && state === 'stopped' ? (
          <Banner
            key={documentId}
            tone="error"
            message={photoStopped(index + 1, reason)}
            // A photo whose file is gone never gets through.
            {...(reason !== 'file_missing' && {
              action: { label: SEND_AGAIN, busy: false, onPress: () => void retryReportPhoto(documentId) },
            })}
          />
        ) : null,
      )}
      <PhotoGrid>
        {photos.map((photo, index) => {
          const position = index + 1;
          const mark = markOf(photo.state);
          return (
            <PhotoTile
              key={photo.documentId}
              name={[photoName(position), mark?.label].filter(Boolean).join(', ')}
              // The phone deletes its copy once the server has the photo.
              uri={photo.state === 'registered' ? null : photoUri(photo.documentId)}
              mark={mark}
              broken={NO_PREVIEW}
              {...(editable && {
                remove: { label: removePhotoLabel(position), onPress: () => void remove(position, photo) },
              })}
            />
          );
        })}
      </PhotoGrid>
    </View>
  );
}

const styles = StyleSheet.create({ photos: { gap: 12 } });
