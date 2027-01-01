import type { AppPlatform } from '@werkflow/contracts/app-headers';
import { createQueue } from '@/store/queue';
import { jpegName } from '@/photos/image-type';
import { DOCUMENT_MAX_FILE_SIZE_BYTES } from '@werkflow/contracts/document-limits';
import { isStorableText } from '@werkflow/contracts/storable-text';
import { jobPhotoUploadTicketSchema, uploadStateSchema } from '@werkflow/contracts/uploads';
import { isForbidden, type Answer, type createFieldSyncClient } from '@/api/field-sync-client';
import { answerOf } from '@/operations/operations';
import { createPasses } from '@/operations/passes';
import { imageTypeOf } from '@/photos/image-type';
import type { NewPhoto, PhotoStore, StoredPhoto } from '@/photos/photo-store';
import type { AppSession, Binding } from '@/session/session';
import type { Owner } from '@/store/day-store';
import { NO_ACCESS } from '@/store/refusals';

/** The phone's own parts: files in app-private storage, each named by its photo's document id. */
export type PhotoFiles = {
  /** How large a file outside the app's own folder is. */
  sizeOf: (uri: string) => Promise<number>;
  /** The first bytes of a file outside the app's own folder, `TYPE_BYTES` of them or more. */
  startOf: (uri: string) => Promise<Uint8Array>;
  /** Keeps only the upright JPEG with its colour profile and no location tags. Returns its size, or null if conversion failed. */
  keep: (uri: string, name: string) => Promise<number | null>;
  /** The size of a kept file; null when there is none. */
  size: (name: string) => Promise<number | null>;
  names: () => Promise<string[]>;
  /** Clears failed or interrupted encodes while no save can be using the files. */
  clearRenders: () => Promise<void>;
  /** What the camera and the picker left in their own cache folder; none while one of them is open. */
  pickerFiles: (underLock?: boolean) => Promise<string[]>;
  /** False for an empty camera output. A damaged or unreadable image throws. */
  pickerJpeg: (uri: string) => Promise<boolean>;
  /** Deletes a kept file. None is no failure. */
  remove: (name: string) => Promise<void>;
  /** Deletes the copy the camera or the picker left in the app's cache, and nothing outside it. */
  removeSource: (uri: string) => Promise<void>;
  /** Puts the file to a signed address and answers the HTTP status. Throws when the transfer broke off. */
  upload: (name: string, address: string, contentType: string, signal: AbortSignal) => Promise<number>;
};

/** One picture from the camera or the library. Its id and time belong to the press, so saving it again makes no second photo. */
export type TakenPhoto = Omit<NewPhoto, 'sizeBytes' | 'contentType'> & {
  readonly owner: Owner;
  readonly source: string;
};

/** `on_device` says that the phone holds the photo, not that the server has it. */
export type PhotoSaveResult =
  | 'on_device'
  | 'not_saved'
  | 'too_large'
  | 'no_photo'
  | 'unsafe_photo'
  | 'too_many';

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
 * `held`: waiting on its report or a previous registration.
 * Whether the next photo may still get through. `wait`: nothing does before the next trigger.
 * `broke_off`: this photo's transfer did not end, which says nothing sure about the next one.
 */
type Step = 'next' | 'broke_off' | 'wait' | 'held';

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
  platform,
  sendOperations,
  createId,
}: {
  session: AppSession;
  client: Pick<ReturnType<typeof createFieldSyncClient>, 'request'>;
  store: PhotoStore;
  files: PhotoFiles;
  platform: AppPlatform;
  sendOperations: () => Promise<void>;
  createId: () => string;
}) {
  /** Saves and clean-ups run one after the other: a file is in place before its row, and must not look left over. */
  const inTurn = createQueue();
  let inUse: ((source: string) => boolean) | undefined;

  async function discard(source: string): Promise<void> {
    await files.removeSource(source);
    await store.discarded(source);
  }

  /**
   * Deletes originals nobody will save any more, unless a live import still holds them. A full store cannot
   * remember them for later, so each file goes at once. What could be remembered is tried again by `clean`.
   */
  const dropSources = (sources: readonly string[]): Promise<void> =>
    inTurn(async () => {
      for (const source of sources) {
        if (inUse?.(source)) continue;
        await store.discard(source).catch(() => undefined);
        await discard(source).catch(() => undefined);
      }
    });

  /**
   * Deletes the phone's copy of each photo the server has, each file no row names, which a save that
   * broke off left, and what the picker left and no report waits for. It reads the rows first: a store
   * that does not answer deletes nothing.
   */
  async function clean(): Promise<void> {
    await files.clearRenders().catch(() => undefined);
    for (const { source } of await store.pendingSources())
      if (!inUse?.(source)) await discard(source).catch(() => undefined);
    // Listed before the reports are asked: a camera that opens meanwhile first stores its report's claim.
    const left = await files.pickerFiles().catch(() => []);
    if (left.length) {
      // Only Android hands a picture out after the app ended. The iPhone asks the store all the same: a
      // picture that was just picked is in its import by the time the store answers.
      const awaited = await store.awaitsPicker().then(
        (claimed) => claimed && platform === 'android',
        () => true,
      );
      for (const source of awaited ? [] : left)
        if (!inUse?.(source)) await files.removeSource(source).catch(() => undefined);
    }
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
    if (!isForbidden(answer)) await store.stop(owner, documentId, answer.verdict.code);
    return 'next';
  }

  const guards = (owner: Owner, documentId: string) => ({
    onlyOpen: true,
    mayDispatch: () => store.maySend(owner, documentId),
    onForbidden: () => store.stop(owner, documentId, NO_ACCESS),
  });

  /** Asks the server where the upload stands and stores what it says. */
  async function learn(binding: Binding, owner: Owner, photo: StoredPhoto): Promise<Step | 'upload'> {
    const { documentId } = photo;
    const answer = await client.request(
      binding,
      { path: `${UPLOADS_PATH}/${documentId}`, ...guards(owner, documentId) },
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

  const hasFile = async ({ documentId, sizeBytes }: Pick<StoredPhoto, 'documentId' | 'sizeBytes'>) =>
    (await files.size(documentId)) === sizeBytes;

  /** Brings one photo as far as it gets now. */
  async function sendOne(binding: Binding, owner: Owner, photo: StoredPhoto): Promise<Step> {
    const { documentId, jobId, contentType, sizeBytes } = photo;
    // Bytes may have left before a restart, or a transfer broke off and its answer is lost.
    if (photo.state === 'uploading') {
      if (!(await store.maySend(owner, documentId))) return 'held';
      const step = await learn(binding, owner, photo);
      if (step !== 'upload') return step;
    }
    const readable = await hasFile(photo).catch(() => null);
    if (readable === null) return 'next';
    if (!readable) {
      await store.stop(owner, documentId, 'file_missing');
      return 'next';
    }
    for (let attempt = 0; attempt < UPLOAD_TRIES; attempt += 1) {
      if (!(await store.maySend(owner, documentId))) return 'held';
      const ticket = await client.request(
        binding,
        {
          path: UPLOADS_PATH,
          ...guards(owner, documentId),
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
      if (!(await store.maySend(owner, documentId))) return 'next';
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
    const attempted = new Set<string>();
    let breaks = 0;
    let photos = await store.read(owner);
    // A previous registration can stop the whole report, including its next picture.
    if (photos.some((photo) => photo.state === 'uploaded' && !photo.held)) await sendOperations();
    rounds: while (session.visit() !== null) {
      let held = false;
      for (const photo of photos.sort((a, b) => turnOf(a) - turnOf(b))) {
        if (photo.held || (photo.state !== 'saved' && photo.state !== 'uploading')) continue;
        if (attempted.has(photo.documentId)) continue;
        const step = await sendOne(binding, owner, photo);
        if (step === 'held') {
          held = true;
          continue;
        }
        attempted.add(photo.documentId);
        brokeOff.delete(photo.documentId);
        if (step === 'broke_off') brokeOff.add(photo.documentId);
        breaks = step === 'broke_off' ? breaks + 1 : 0;
        await sendOperations();
        if (step === 'wait' || breaks === BREAKS_THAT_END_A_PASS || session.visit() === null) break rounds;
      }
      if (!held || session.visit() === null) break;
      // A retry for a later report can release an earlier photo. Only progress earns another round.
      await sendOperations();
      const registered = new Set(
        photos.filter((photo) => photo.state === 'registered').map((photo) => photo.documentId),
      );
      photos = await store.read(owner);
      if (!photos.some((photo) => photo.state === 'registered' && !registered.has(photo.documentId))) break;
    }
    await tidy();
  });

  /** Fixes a picture at this moment for the person who writes the report. */
  const take = (
    { owner, reportId, jobId }: { owner: Owner; reportId: string; jobId: string },
    { uri, name }: { uri: string; name?: string | undefined },
    picking = false,
  ): TakenPhoto | null =>
    session.isOutdated() && !picking
      ? null
      : {
          owner,
          documentId: createId(),
          reportId,
          linkId: createId(),
          jobId,
          fileName: name?.trim().slice(0, 255) || NAMELESS,
          takenAt: new Date().toISOString(),
          source: uri,
        };

  /** Puts a photo on the phone, where it stays until its report is saved. After `not_saved` the same one can be saved again: its source stays. */
  async function save({ owner, source, ...photo }: TakenPhoto): Promise<PhotoSaveResult> {
    const result = await inTurn(async (): Promise<PhotoSaveResult> => {
      try {
        // An earlier save got through, and its source may be gone.
        if ((await store.names()).has(photo.documentId)) return 'on_device';
        const sizeBytes = await files.sizeOf(source);
        if (!imageTypeOf(await files.startOf(source))) return 'no_photo';
        if (sizeBytes > DOCUMENT_MAX_FILE_SIZE_BYTES) return 'too_large';
        const kept = await files.keep(source, photo.documentId);
        if (!kept) return 'unsafe_photo';
        if (kept > DOCUMENT_MAX_FILE_SIZE_BYTES) return 'too_large';
        const contentType = 'image/jpeg';
        const named = jpegName(photo.fileName);
        // The length limit can cut an emoji in half, and the server refuses such a name for good.
        const fileName = isStorableText(named) ? named : NAMELESS;
        return (await store.add(owner, { ...photo, fileName, contentType, sizeBytes: kept }, source))
          ? 'on_device'
          : 'too_many';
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
    return result;
  }

  return {
    take,
    save,
    send,
    tidy,
    dropSources,
    async emptyPicker(current: () => boolean) {
      if (platform !== 'android') return true;
      return inTurn(async () => {
        for (const uri of await files.pickerFiles(true)) {
          if (!current()) return false;
          if (!inUse?.(uri)) await files.removeSource(uri).catch(() => undefined);
        }
        return (await files.pickerFiles(true)).length === 0;
      });
    },
    async recoverPicker() {
      if (platform !== 'android') return null;
      const [uri, ...others] = await files.pickerFiles(true);
      if (!uri) return null;
      if (others.length || inUse?.(uri)) throw new Error('Ambiguous picker output.');
      return (await files.pickerJpeg(uri)) ? uri : null;
    },
    /** An interrupted upload still needs its local copy until the server confirms the bytes. */
    async hasFiles(photos: readonly Pick<StoredPhoto, 'documentId' | 'sizeBytes' | 'state'>[]) {
      for (const photo of photos)
        if (photo.state !== 'uploaded' && photo.state !== 'registered' && !(await hasFile(photo)))
          return false;
      return true;
    },
    /** A failed picker file is due for cleanup on restart, but a live editor can still retry it. */
    protectImports(using: (source: string) => boolean) {
      inUse = using;
    },
    /** Takes a photo out of its report, with its file. */
    remove: (owner: Owner, documentId: string): Promise<void> => store.remove(owner, documentId).then(tidy),
    retry: store.retry,
  };
}
