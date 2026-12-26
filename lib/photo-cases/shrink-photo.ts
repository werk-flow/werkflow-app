import { PHOTO_MAX_BYTES, PHOTO_MAX_EDGE } from './customer-motifs';

const QUALITIES = [0.85, 0.7];
const PROBE_EDGE = 8;

const asJpeg = (canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> =>
  new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

/** Whether anything was drawn: a phone short of memory leaves the canvas empty and reports no error. */
function holdsPicture(canvas: HTMLCanvasElement): boolean {
  const probe = document.createElement('canvas');
  probe.width = PROBE_EDGE;
  probe.height = PROBE_EDGE;
  const context = probe.getContext('2d');
  if (!context) return false;
  context.drawImage(canvas, 0, 0, PROBE_EDGE, PROBE_EDGE);
  return context
    .getImageData(0, 0, PROBE_EDGE, PROBE_EDGE)
    .data.some((value, index) => index % 4 === 3 && value > 0);
}

/**
 * Redraws a photo on the phone as an upright JPEG of at most 2560 px: that saves mobile data and leaves the location
 * behind. Null when this browser cannot open the file or drew nothing.
 */
export async function shrinkPhoto(file: Blob): Promise<Blob | null> {
  const address = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');
  try {
    const picture = new Image();
    picture.src = address;
    await picture.decode();
    const { naturalWidth, naturalHeight } = picture;
    const scale = Math.min(1, PHOTO_MAX_EDGE / Math.max(naturalWidth, naturalHeight));
    canvas.width = Math.max(1, Math.round(naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.imageSmoothingQuality = 'high';
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    if (!holdsPicture(canvas)) return null;
    // A screenshot can be see-through, which a JPEG would turn black.
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (const quality of QUALITIES) {
      const jpeg = await asJpeg(canvas, quality);
      if (jpeg?.type === 'image/jpeg' && jpeg.size > 0 && jpeg.size <= PHOTO_MAX_BYTES) return jpeg;
    }
    return null;
  } catch {
    // The browser does not know the format, or the file is no picture: the page asks for another one.
    return null;
  } finally {
    URL.revokeObjectURL(address);
    // An iPhone frees the memory of a canvas only when it gets small.
    canvas.width = 0;
    canvas.height = 0;
  }
}
