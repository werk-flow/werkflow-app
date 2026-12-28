import { createQueue } from '@/store/queue';
import { jpegName } from '@/photos/image-type';
import { DOCUMENT_MAX_FILE_SIZE_BYTES } from '@werkflow/contracts/document-limits';
import {
  jobPhotoUploadTicketRequestSchema,
  jobPhotoUploadTicketSchema,
  uploadStateSchema,
} from '@werkflow/contracts/uploads';
import type { Answer, createFieldSyncClient } from '@/api/field-sync-client';
import { answerOf } from '@/operations/operations';
import { createPasses, ownerOf } from '@/operations/passes';
import type { NewPhoto, PhotoStore, StoredPhoto } from '@/photos/photo-store';
import type { AppSession, Binding } from '@/session/session';
import type { Owner } from '@/store/day-store';

/** The phone's own parts: files in app-private storage, each named by its photo's document id. */
export type PhotoFiles = {
  /** How large a file outside the app's own folder is. */
  sizeOf: (uri: string) => Promise<number>;
  /** Keeps only the upright JPEG with its colour profile and no location tags. Returns its size, or null if conversion failed. */
  keep: (uri: string, name: string) => Promise<number | null>;
  /** The size of a kept file; null when there is none. */
  size: (name: string) => Promise<number | null>;
  names: () => Promise<string[]>;
  /** Clears failed or interrupted encodes while no save can be using the files. */
  clearRenders: () => Promise<void>;
  /** Deletes a kept file. None is no failure. */
  remove: (name: string) => Promise<void>;
  /** Deletes the copy the camera or the picker left in the app's cache, and nothing outside it. */
  removeSource: (uri: string) => Promise<void>;
  /** Puts the file to a signed address and answers the HTTP status. Throws when the transfer broke off. */
  upload: (name: string, address: string, contentType: string, signal: AbortSignal) => Promise<number>;
};

/** One picture from the camera or the library. Its id and time belong to the press, so saving it again makes no second photo. */
type TakenPhoto = Omit<NewPhoto, 'sizeBytes'> & { readonly owner: Owner; readonly source: string };

/** `on_device` says that the phone holds the photo, not that the server has it. */
type PhotoSaveResult = 'on_device' | 'not_saved' | 'too_large' | 'no_photo' | 'unsafe_photo';

const UPLOADS_PATH = '/api/field-sync/v1/uploads';
/** What the web calls a photo whose file has no name. */
const NAMELESS = 'Foto.jpg';
/** An address that ended is renewed once in a pass. Storage that still refuses waits for the next trigger. */
const UPLOAD_TRIES = 2;
/** As long as the server signs an address for. Counted here, because the phone's own clock may be wrong. */
const UPLOAD_LIMIT_MS = 30 * 60 * 1000;
/** One transfer that breaks off may be the photo's fault. This many in a row are the connection's. */
const BREAKS_THAT_END_A_PASS = 2;

/**
 * Whether the next photo may still get through. `wait`: nothing does before the next trigger.
 * `broke_off`: this photo's transfer did not end, which says nothing sure about the next one.
 */
type Step = 'next' | 'broke_off' | 'wait';

/**
 * A photo's way from the camera to the server (decision 0013, „Photos on the device“ and „Background upload
 * is reconciled, not trusted“). It lies in the app's own storage before it counts as saved. Each step
 * is stored before it starts, so a restart asks the server where it stands instead of guessing.
 */
export function createPhotos({
  session,
  client,
  store,
  files,
  sendOperations,
  createId,
}: {
  session: AppSession;
  client: Pick<ReturnType<typeof createFieldSyncClient>, 'request'>;
  store: PhotoStore;
  files: PhotoFiles;
  sendOperations: () => Promise<void>;
  createId: () => string;
}) {
  /** Saves and clean-ups run one after the other: a file is in place before its row, and must not look left over. */
  const inTurn = createQueue();

  async function discard(source: string): Promise<void> {
    await files.removeSource(source);
    await store.discarded(source);
  }

  /**
   * Deletes the phone's copy of each photo the server has, and each file no row names, which a save that
   * broke off left. It reads the rows first: a store that does not answer deletes nothing.
   */
  async function clean(): Promise<void> {
    await files.clearRenders().catch(() => undefined);
    for (const { source } of await store.pendingSources()) await discard(source).catch(() => undefined);
    const states = await store.names();
    for (const name of await files.names()) if (!states.has(name)) await files.remove(name);
    for (const [name, state] of states)
      if (state === 'registered') {
        await files.remove(name);
        // The file goes first. Without its row nobody would look for it again.
        await store.forget(name);
      }
  }
  const tidy = (): Promise<void> => inTurn(clean).catch(() => undefined);

  /** What an answer without a result means for the pass. A refusal for good stops the photo. */
  async function unanswered(
    owner: Owner,
    { documentId }: StoredPhoto,
    answer: Exclude<Answer<unknown>, { kind: 'ok' }>,
  ): Promise<Step> {
    if (answer.kind === 'failed') return 'next';
    if (answer.kind !== 'refused' || answerOf(answer.verdict, answer.status).means !== 'refused')
      return 'wait';
    await store.stop(owner, documentId, answer.verdict.code);
    return 'next';
  }

  /** Asks the server where the upload stands and stores what it says. */
  async function learn(binding: Binding, owner: Owner, photo: StoredPhoto): Promise<Step | 'upload'> {
    const { documentId } = photo;
    const answer = await client.request(
      binding,
      { path: `${UPLOADS_PATH}/${documentId}`, onlyOpen: true },
      uploadStateSchema,
    );
    if (answer.kind !== 'ok') return unanswered(owner, photo, answer);
    if (answer.value.documentId !== documentId) return 'wait';
    const { state } = answer.value;
    if (state === 'none' || state === 'reserved') return 'upload';
    if (state === 'registered') await store.registered(owner, documentId);
    else await store.uploaded(owner, photo);
    return 'next';
  }

  /** Transfers the file. The end of the session ends the transfer. Answers the status, or null when it broke off. */
  async function transfer(binding: Binding, { documentId, contentType }: StoredPhoto, address: string) {
    if (session.visit() === null) return null;
    const stopped = new AbortController();
    const deadline = setTimeout(() => stopped.abort(), UPLOAD_LIMIT_MS);
    const ended = new Promise<null>((resolve) =>
      stopped.signal.addEventListener('abort', () => resolve(null), { once: true }),
    );
    const unsubscribe = session.subscribe(() => {
      if (!session.isLive(binding) || session.isOutdated()) stopped.abort();
    });
    if (!session.isLive(binding) || session.isOutdated()) stopped.abort();
    try {
      return stopped.signal.aborted
        ? null
        : await Promise.race([files.upload(documentId, address, contentType, stopped.signal), ended]);
    } catch {
      return null;
    } finally {
      clearTimeout(deadline);
      unsubscribe();
    }
  }

  /** Brings one photo as far as it gets now. */
  async function sendOne(binding: Binding, owner: Owner, photo: StoredPhoto): Promise<Step> {
    const { documentId, jobId, contentType, sizeBytes } = photo;
    // Bytes may have left before a restart, or a transfer broke off and its answer is lost.
    if (photo.state === 'uploading') {
      const step = await learn(binding, owner, photo);
      if (step !== 'upload') return step;
    }
    const readable = await files.size(documentId).then(
      (size) => size === sizeBytes,
      () => null,
    );
    if (readable === null) return 'next';
    if (!readable) {
      await store.stop(owner, documentId, 'file_missing');
      return 'next';
    }
    for (let attempt = 0; attempt < UPLOAD_TRIES; attempt += 1) {
      const ticket = await client.request(
        binding,
        {
          path: UPLOADS_PATH,
          onlyOpen: true,
          method: 'POST',
          body: JSON.stringify({ documentId, jobId, contentType, sizeBytes }),
        },
        jobPhotoUploadTicketSchema,
      );
      if (ticket.kind !== 'ok') {
        // The server's answer for an id it has registered already, as after a lost answer.
        if (ticket.kind === 'refused' && ticket.verdict.code === 'idempotency_conflict') {
          const step = await learn(binding, owner, photo);
          if (step !== 'upload') return step;
        }
        return unanswered(owner, photo, ticket);
      }
      if (ticket.value.documentId !== documentId || ticket.value.contentType !== contentType) return 'wait';
      await store.uploading(owner, documentId);
      const status = await transfer(binding, photo, ticket.value.uploadUrl);
      if (status === null) return 'broke_off';
      if (status >= 200 && status < 300) {
        await store.uploaded(owner, photo);
        return 'next';
      }
    }
    return 'next';
  }

  /** The photos whose last transfer broke off, the latest last. They go after all others, so none of them holds one back. */
  const brokeOff = new Set<string>();
  const turnOf = ({ documentId }: StoredPhoto): number => [...brokeOff].indexOf(documentId);

  const send = createPasses(session, async (binding, owner) => {
    await tidy();
    let breaks = 0;
    for (const photo of (await store.read(owner)).sort((a, b) => turnOf(a) - turnOf(b))) {
      if (photo.state !== 'saved' && photo.state !== 'uploading') continue;
      const step = await sendOne(binding, owner, photo);
      brokeOff.delete(photo.documentId);
      if (step === 'broke_off') brokeOff.add(photo.documentId);
      breaks = step === 'broke_off' ? breaks + 1 : 0;
      void sendOperations();
      if (step === 'wait' || breaks === BREAKS_THAT_END_A_PASS || session.visit() === null) break;
    }
    await tidy();
  });

  /** Fixes a picture at this moment for the signed-in person; null before the server named their organization. */
  function take(
    jobId: string,
    picture: { uri: string; contentType: string; name?: string },
  ): TakenPhoto | null {
    const binding = session.binding();
    const owner = binding && ownerOf(binding);
    if (!owner || session.isOutdated()) return null;
    return {
      owner,
      documentId: createId(),
      jobId,
      fileName: picture.name?.trim().slice(0, 255) || NAMELESS,
      contentType: picture.contentType,
      takenAt: new Date().toISOString(),
      source: picture.uri,
    };
  }

  /** Puts a photo on the phone, then sends. After `not_saved` the same one can be saved again: its source stays. */
  async function save({ owner, source, ...photo }: TakenPhoto): Promise<PhotoSaveResult> {
    const result = await inTurn(async (): Promise<PhotoSaveResult> => {
      try {
        // An earlier save got through, and its source may be gone.
        if ((await store.names()).has(photo.documentId)) return 'on_device';
        if (!jobPhotoUploadTicketRequestSchema.shape.contentType.safeParse(photo.contentType).success)
          return 'no_photo';
        const sizeBytes = await files.sizeOf(source);
        if (sizeBytes === 0) return 'no_photo';
        if (sizeBytes > DOCUMENT_MAX_FILE_SIZE_BYTES) return 'too_large';
        const kept = await files.keep(source, photo.documentId);
        if (!kept) return 'unsafe_photo';
        if (kept > DOCUMENT_MAX_FILE_SIZE_BYTES) return 'too_large';
        const contentType = 'image/jpeg';
        const fileName = jpegName(photo.fileName);
        await store.add(owner, { ...photo, fileName, contentType, sizeBytes: kept }, source);
        return 'on_device';
      } catch {
        return 'not_saved';
      }
    });
    if (result !== 'not_saved') {
      if (result !== 'on_device') await store.discard(source).catch(() => undefined);
      await discard(source).catch(() => undefined);
    }
    // A copy without its row must not take the room the next try needs.
    if (result !== 'on_device') await tidy();
    if (result === 'on_device') void send();
    return result;
  }

  return { take, save, send, tidy };
}
