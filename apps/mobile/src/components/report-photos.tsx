import { useState } from 'react';
import { STORAGE_FAILED } from '@/clock-messages';
import { Image, StyleSheet, View } from 'react-native';
import { SEND_AGAIN } from '@/clock-messages';
import { RetryBanner } from '@/components/retry-banner';
import { confirmDeletion } from '@/components/questions';
import { Banner } from '@/components/ui/banner';
import { Text } from '@/components/ui/text';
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
import { bindQuestion, removeReportPhoto, retryReportPhoto } from '@/session/phone-session';

const MARKS = {
  registered: { symbol: 'cloud-check', role: 'foreground', label: PHOTO_MARKS.registered },
  stopped: { symbol: 'circle-x', role: 'destructive', label: PHOTO_MARKS.stopped },
} as const;
const markOf = (state: string) => (state === 'registered' || state === 'stopped' ? MARKS[state] : null);

/** The photos of a report as tiles. One that stopped says why, and goes again or is taken out. */
export function ReportPhotos({
  photos,
  editable,
  parent,
}: {
  photos: readonly ReportPhoto[];
  editable: boolean;
  parent: string;
}) {
  const [failed, setFailed] = useState(false);
  const remove = async (position: number, { documentId, state }: ReportPhoto) => {
    const current = bindQuestion();
    if ((await confirmDeletion(removePhotoQuestion(position, state))) && current())
      setFailed(!(await removeReportPhoto(documentId)));
  };
  if (photos.length === 0) return null;
  return (
    <View style={styles.photos}>
      {failed && <Banner tone="error" message={STORAGE_FAILED} />}
      {photos.map(({ documentId, state, reason }, index) => {
        if (!editable || state !== 'stopped') return null;
        const message = photoStopped(index + 1, reason, parent);
        if (parent !== 'ready' || reason === 'file_missing')
          return <Banner key={documentId} tone="error" message={message} />;
        return (
          <RetryBanner
            key={documentId}
            tone="error"
            message={message}
            label={SEND_AGAIN}
            retry={async () => setFailed(!(await retryReportPhoto(documentId)))}
          />
        );
      })}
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

export function ReportAttachment({ id, position }: { id: string; position: number }) {
  const [unavailable, setUnavailable] = useState(false);
  // A registered attachment may only exist on the server. Keep its place in the frozen list.
  return (
    <View>
      <Text>{photoName(position)}</Text>
      {unavailable ? (
        <Text tone="quiet">{NO_PREVIEW}</Text>
      ) : (
        <Image
          accessible
          source={{ uri: photoUri(id) }}
          alt={photoName(position)}
          resizeMode="contain"
          resizeMethod="resize"
          style={styles.photo}
          onError={() => setUnavailable(true)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ photo: { width: '100%', aspectRatio: 4 / 3 }, photos: { gap: 12 } });
