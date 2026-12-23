'use client';

import { isPastUnsentLimit } from '@werkflow/domain/draft-limits';

import { FIELD_SYNC_OPERATIONS_PATH, WORK_ARTIFACT_DRAFT_KIND } from '@werkflow/contracts/operations';
import {
  WORK_ARTIFACT_DRAFT_REFERENCES,
  type WorkArtifactDraftReference,
} from '@werkflow/contracts/work-artifact-types';
import { readInBackground } from '@/lib/data/background-read-client';
import { uploadDocumentDirect, type UploadFailureReason } from '@/lib/documents/upload-client';
import { logError } from '@/lib/logging';
import { z } from '@/lib/zod';
import {
  changeDraftOnDevice,
  deleteShownDraftsOnDevice,
  listDraftsInScopeOnDevice,
  listDraftsOnDevice,
  type DraftHolder,
  type DraftRefusal,
  type DraftScope,
  type ShownDrafts,
  type StoredDraft,
} from './draft-store';
import { TODAY_WIPE_KEY, todayWipeGeneration } from './today-wipe';
import { createListeners } from '@/lib/listeners';

// Sends the report drafts a phone keeps (decision record 0010, the report
// draft amendment). Each photo goes to storage through the document upload
// path, which registers stored bytes on a retry instead of sending them again.
// Then one `work_artifact.draft` operation attaches the draft and its photos:
// a resend repeats the operation id, so the server writes one revision. The
// server's outcome decides what stays on the phone, never the device.

/** What a send left of one draft. */
export type DraftSendOutcome =
  /** The server holds the draft; the phone no longer does. */
  | 'sent'
  /** No answer yet: no signal, a server failure or a session that needs a new sign-in. The draft waits. */
  | 'waiting'
  /** The server refused it; the person decides what happens to it. */
  | 'refused'
  /** The person lost access to the job; the draft is never sent again. */
  | 'no_access'
  /** Nothing was sent: the draft is gone, open in the editor, incomplete or past its limit. */
  | 'skipped'
  /**
   * Nothing was sent: the save asked for one state of the draft, and another tab changed or sealed it
   * since. The saving form keeps its text.
   */
  | 'changed';

/** The photo upload running now: which draft, and how many of its photos storage already holds. */
export type DraftSendProgress = { draftId: string; uploaded: number; total: number };

let holder: DraftHolder | null = null;
/**
 * The wipe signal when the page named the holder (today-wipe.ts). Every sign-out and every sign-in
 * page writes a new one, so a tab whose session may now belong to someone else sends nothing more
 * until a page names its holder again.
 */
let holderGeneration: string | null = null;

/**
 * A send's claim on the tab: the person it was queued for and the wipe signal of that moment. It
 * holds while no sign-out or sign-in page wrote a new signal and no page named another person. A
 * claim `byPage` comes from the page that named the holder; otherwise a session end made it for the
 * person its session read named, and it holds while no page of this tab names someone else.
 */
type SendClaim = { owner: DraftHolder; generation: string | null; byPage: boolean };

function claimFor(owner: DraftHolder): SendClaim {
  const named =
    holder !== null && holder.userId === owner.userId && holder.organizationId === owner.organizationId;
  return { owner, generation: named ? holderGeneration : null, byPage: true };
}

function stillHolder(claim: SendClaim): boolean {
  if (claim.generation === null || todayWipeGeneration() !== claim.generation) return false;
  // A holder a page named before the claim's wipe signal no longer counts; one named since must be the claim's person.
  if (!claim.byPage) return holderGeneration !== claim.generation || holder?.userId === claim.owner.userId;
  return (
    claim.generation === holderGeneration &&
    holder?.userId === claim.owner.userId &&
    holder.organizationId === claim.owner.organizationId
  );
}

/** The holder the page of this tab named, while no sign-out or sign-in page wrote a wipe signal since. */
export function pageHolder(): DraftHolder | null {
  return holderGeneration === todayWipeGeneration() ? holder : null;
}

/** The photo transfer running now: a page that names another person aborts it. */
let activeTransfer: AbortController | null = null;
/**
 * Ended by every `online`, then replaced: the draft requests that left before the network returned.
 * One that hangs on the lost connection, as in a dead spot, would hold every later send of the
 * phone, the time events of the sync runner's pass included.
 */
let connection = new AbortController();
let progress: DraftSendProgress | null = null;
let listening = false;
/** One send at a time: two triggers never upload the same photo twice. */
let queue: Promise<unknown> = Promise.resolve();
/** Each open editor's own guard: a draft is open while any guard names it. */
const openInEditor = new Set<{ draftId: string }>();
const { subscribe, notify } = createListeners();

/** Tells `listener` whenever a draft or the upload progress changed. Returns the unsubscribe. */
export function subscribeToDrafts(listener: () => void): () => void {
  return subscribe(listener);
}

export function draftSendProgress(): DraftSendProgress | null {
  return progress;
}

/** Tells every list of this tab that the editor changed a draft on the device. */
export function draftChangedOnDevice(): void {
  notify();
}

/**
 * Marks a draft as open in one editor of this tab until the returned function runs: it is not sent
 * by itself meanwhile, and the lists leave it out (`isDraftOpenInEditor`). Each editor holds its own
 * guard, so a release that comes late, after the draft was opened again, removes only its own.
 */
export function keepDraftOpen(draftId: string): () => void {
  const guard = { draftId };
  openInEditor.add(guard);
  notify();
  return () => {
    openInEditor.delete(guard);
    notify();
  };
}

/** Whether an editor of this tab holds the draft open. */
export function isDraftOpenInEditor(draftId: string): boolean {
  return [...openInEditor].some((guard) => guard.draftId === draftId);
}

const verdictSchema = z.object({
  outcome: z.string(),
  code: z.string(),
  // A name this version does not know leaves the draft whole.
  reference: z.enum(WORK_ARTIFACT_DRAFT_REFERENCES).optional().catch(undefined),
});
type Verdict = z.infer<typeof verdictSchema>;
const answerSchema = z.union([z.object({ results: z.array(verdictSchema).length(1) }), verdictSchema]);

/** The server's verdict on the one operation sent, or null when no readable answer came. */
async function attach(draft: StoredDraft): Promise<(Verdict & { status: number }) | null> {
  try {
    const response = await fetch(FIELD_SYNC_OPERATIONS_PATH, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      // Ended by the network's return, it is no answer: the sealed draft goes again, unchanged, and
      // the server records an operation id once.
      signal: connection.signal,
      body: JSON.stringify({
        operations: [
          {
            operationId: draft.operationId,
            kind: WORK_ARTIFACT_DRAFT_KIND,
            capturedAt: draft.updatedAt,
            sentAt: new Date().toISOString(),
            organizationId: draft.organizationId,
            actorUserId: draft.userId,
            payload: {
              artifactId: draft.id,
              revisionId: draft.revisionId,
              authorId: draft.userId,
              jobId: draft.jobId,
              kind: draft.kind,
              visibility: draft.visibility,
              capturedAt: draft.capturedAt,
              title: draft.title,
              content: draft.content,
              photos: draft.photos.map((photo) => ({ linkId: photo.id, documentId: photo.documentId })),
            },
          },
        ],
      }),
    });
    const answer = answerSchema.safeParse(await response.json());
    if (!answer.success) return null;
    const verdict = 'results' in answer.data ? answer.data.results[0] : answer.data;
    return verdict ? { ...verdict, status: response.status } : null;
  } catch {
    // best-effort: without signal, or with a page that is no answer, the draft waits for the next send.
    return null;
  }
}

/**
 * Whether the server still lets the person see the job's Arbeitsnachweise. The upload path names
 * no reason for a refusal, so the reader of that list answers: it applies the same job access rule.
 * Null when it could not be asked.
 */
async function lostJobAccess(jobId: string): Promise<boolean | null> {
  const read = await readInBackground('work-artifacts', { targetType: 'job', targetId: jobId });
  if (read.success) return false;
  if (read.error === 'background_read_failed' || read.error === 'load_failed') return null;
  return read.error === 'not_authorized' || read.error === 'no_active_org' || read.error === 'not_a_member';
}

/** Upload failures another try can mend: no signal, a slow transfer, storage or the server failing for now. */
const WAITING_UPLOAD_REASONS: ReadonlySet<UploadFailureReason> = new Set([
  'interrupted',
  'timeout',
  'storage_refused',
  'not_saved',
]);

function refusedNow(kind: DraftRefusal['kind']): DraftRefusal {
  return { kind, at: new Date().toISOString() };
}

/** Uploads the photos storage does not hold yet. Returns null when all are saved, else what the draft is left as. */
async function uploadPhotos(claim: SendClaim, draft: StoredDraft): Promise<DraftSendOutcome | null> {
  const { owner } = claim;
  let uploaded = draft.photos.filter((photo) => photo.documentId !== null).length;
  for (const photo of draft.photos) {
    if (photo.documentId !== null) continue;
    if (!stillHolder(claim)) return 'waiting';
    // A sign-out or a sign-in page in another tab during the transfer aborts it: the photo must not
    // be registered with the next person's session.
    const transfer = new AbortController();
    activeTransfer = transfer;
    const abortOnWipe = (event: StorageEvent): void => {
      if (event.key === TODAY_WIPE_KEY || event.key === null) transfer.abort();
    };
    window.addEventListener('storage', abortOnWipe);
    progress = { draftId: draft.id, uploaded, total: draft.photos.length };
    notify();
    const result = await uploadDocumentDirect({
      file: new File([photo.blob], photo.name, { type: photo.blob.type }),
      target: { kind: 'job', jobId: draft.jobId },
      category: 'photo',
      transferred: photo.transferred,
      // Ended by the network's return, it is an interruption: the draft waits.
      signal: AbortSignal.any([transfer.signal, connection.signal]),
      expectedUploaderId: owner.userId,
    }).finally(() => {
      window.removeEventListener('storage', abortOnWipe);
      if (activeTransfer === transfer) activeTransfer = null;
    });
    if (!stillHolder(claim)) return 'waiting';
    // A saved upload whose answer names no document was registered by an earlier try's lost answer.
    const documentId =
      result.status === 'saved' ? (result.saved?.id ?? photo.transferred?.documentId ?? null) : null;
    const transferred = result.status === 'failed' ? result.transferred : photo.transferred;
    const kept = await changeDraftOnDevice(owner, draft.id, (current) =>
      // A sealed draft may be on the server as it is: an upload that ends later never changes it.
      current && !current.sealed
        ? {
            ...current,
            photos: current.photos.map((entry) =>
              entry.id === photo.id ? { ...entry, documentId, transferred } : entry,
            ),
          }
        : current,
    );
    if (!kept || kept.sealed) return null;
    if (documentId !== null) {
      uploaded += 1;
      continue;
    }
    const reason = result.status === 'failed' ? result.reason : null;
    // Another person's session: like every other stop of that kind, the draft waits for its author.
    if (reason === 'uploader_changed') return 'waiting';
    if (reason !== null && WAITING_UPLOAD_REASONS.has(reason)) return 'waiting';
    // The access read and the refusal speak for the author only while the tab is still theirs, and
    // only under the organization a page named: a session end's send runs under the active one, which
    // may not be the draft's, so a refusal there says nothing about the draft and it waits.
    if (!stillHolder(claim) || !claim.byPage) return 'waiting';
    const lost = reason === 'refused' ? await lostJobAccess(draft.jobId) : false;
    if (lost === null || !stillHolder(claim)) return 'waiting';
    await markRefused(owner, draft, lost ? 'no_access' : 'failed');
    return lost ? 'no_access' : 'refused';
  }
  return null;
}

/**
 * Changes the draft an answer was given for. One deleted meanwhile and written anew under its id, as
 * by an editor still open in another tab, has its own operation: the answer says nothing about it.
 */
async function changeAnswered(
  owner: DraftHolder,
  answered: StoredDraft,
  change: (current: StoredDraft) => StoredDraft | null,
): Promise<void> {
  await changeDraftOnDevice(owner, answered.id, (current) =>
    current?.operationId === answered.operationId ? change(current) : current,
  );
}

/**
 * Marks the draft as refused. `dead` is its reference the server does not hold: it leaves the draft,
 * whose text and photos stay, so the person can send it again. The form has no field for the site
 * and shows a deleted instruction as none, so the person could not take it out.
 */
async function markRefused(
  owner: DraftHolder,
  answered: StoredDraft,
  kind: DraftRefusal['kind'],
  dead?: WorkArtifactDraftReference,
): Promise<void> {
  // A refusal is a known answer: the server holds nothing of it, so the draft may change again.
  await changeAnswered(owner, answered, (current) => {
    const content = { ...current.content };
    if (dead) delete content[dead];
    return { ...current, content, sealed: false, refusal: refusedNow(kind) };
  });
}

/** How often one send uploads photos another tab added meanwhile before it leaves the rest for the next send. */
const UPLOAD_PASSES = 3;

/**
 * Uploads the draft's photos and seals it, checked in the seal's own transaction: a photo another
 * tab added meanwhile is uploaded in the next pass, so a sealed draft always names every photo.
 * Answers the sealed draft, or what the draft is left as.
 */
/** Whether the browser says it has no network: then nothing is sent, and no draft is sealed for nothing. */
function knownOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

async function uploadAndSeal(
  claim: SendClaim,
  first: StoredDraft,
  expected: string | null,
): Promise<{ sealed: StoredDraft; sealedHere: boolean } | DraftSendOutcome> {
  let draft = first;
  let changed = false;
  let sealedHere = false;
  for (let pass = 0; pass < UPLOAD_PASSES; pass += 1) {
    if (!stillHolder(claim) || knownOffline()) return 'waiting';
    const left = draft.sealed ? null : await uploadPhotos(claim, draft);
    if (left !== null) return left;
    if (!stillHolder(claim)) return 'waiting';
    // Sealed before the request leaves: from here the server may hold the draft, whatever answer arrives.
    const current = await changeDraftOnDevice(claim.owner, draft.id, (stored) => {
      // A save that decided on one state of the draft never seals another tab's.
      changed = expected !== null && stored !== null && stored.updatedAt !== expected;
      const seals =
        stored !== null &&
        !changed &&
        (stored.sealed || stored.photos.every((photo) => photo.documentId !== null));
      // Whether an attach of the draft may still be open from before: then only its answer unseals it.
      sealedHere = seals && !stored.sealed;
      return seals ? { ...stored, sealed: true, refusal: null } : stored;
    });
    if (!current) return 'skipped';
    if (changed) return 'changed';
    if (current.sealed) return { sealed: current, sealedHere };
    draft = current;
  }
  return 'waiting';
}

/**
 * Who asked for a send. `automatic`: a trigger, which sends only a draft that may go by itself.
 * `session_end`: „Jetzt senden“ before a session ends, which also sends a draft unchanged for seven
 * days. `person`: „Erneut senden“ or a save, which also sends a refused draft and one open in an editor.
 */
type SendPolicy = 'automatic' | 'session_end' | 'person';

/** Sends one draft of the holder under `policy`. */
async function sendOne(
  claim: SendClaim,
  draftId: string,
  policy: SendPolicy,
  expected: string | null = null,
): Promise<DraftSendOutcome> {
  const { owner } = claim;
  const draft = (await listDraftsOnDevice(owner)).find((entry) => entry.id === draftId);
  if (!draft) return 'skipped';
  if (expected !== null && draft.updatedAt !== expected) return 'changed';
  if (draft.refusal?.kind === 'no_access') return 'no_access';
  if (!draft.ready) return 'skipped';
  if (
    policy !== 'person' &&
    (isDraftOpenInEditor(draftId) ||
      draft.refusal !== null ||
      (policy === 'automatic' && isPastUnsentLimit(draft)))
  )
    return 'skipped';
  const prepared = await uploadAndSeal(claim, draft, expected);
  if (prepared === 'waiting' && expected !== null) {
    // A save that waits closes its form: only while the draft still holds what that save decided on.
    const now = (await listDraftsOnDevice(owner)).find((entry) => entry.id === draftId);
    if (now?.updatedAt !== expected) return 'changed';
  }
  if (typeof prepared === 'string') return prepared;
  const { sealed, sealedHere } = prepared;
  // The seal's transaction can outlast a sign-in elsewhere: the claim is checked again right before the request.
  if (!stillHolder(claim)) return 'waiting';
  const verdict = await attach(sealed);
  if (verdict === null) return 'waiting';
  if (verdict.outcome === 'accepted' || verdict.outcome === 'replayed') {
    await changeAnswered(owner, sealed, () => null);
    return 'sent';
  }
  // An unknown outcome of a newer server is a retry for a server failure and a refusal otherwise.
  const retry =
    verdict.outcome === 'retry' ||
    (verdict.outcome !== 'rejected' && verdict.outcome !== 'conflict' && verdict.status >= 500);
  // A refusal that came while the tab changed hands may answer another person's session: it says nothing about the author.
  if (retry || !stillHolder(claim)) return 'waiting';
  // The session's active organization is another one; the draft waits for its own. Still sealed when an
  // earlier attach may have arrived, since only a resend of the same content can learn that; unsealed
  // when this send sealed it, because the server refused this one before it wrote anything.
  if (verdict.outcome === 'rejected' && verdict.code === 'organization_mismatch') {
    if (sealedHere)
      await changeDraftOnDevice(owner, draftId, (current) =>
        current?.sealed && current.updatedAt === sealed.updatedAt ? { ...current, sealed: false } : current,
      );
    return 'waiting';
  }
  const lost = verdict.outcome === 'rejected' && verdict.code === 'forbidden';
  await markRefused(owner, sealed, lost ? 'no_access' : 'failed', verdict.reference);
  return lost ? 'no_access' : 'refused';
}

/**
 * Runs one send while no other tab of the phone sends: two tabs never upload the same photo twice
 * or attach different photos under one operation. A browser without the Web Locks API sends
 * within the tab only.
 */
function acrossTabs<T>(run: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  // `then` flattens the lock's answer: the DOM typing returns the callback's promise wrapped once more.
  return locks ? locks.request('werkflow-draft-send', run).then((result) => result) : run();
}

function enqueue<T>(run: () => Promise<T>): Promise<T> {
  const result = queue.then(() => acrossTabs(run));
  queue = result.catch((error: unknown) => {
    // A full or refused device store: the draft stays as it was, and the list shows its own read failure.
    logError('draft sync: send failed', error);
  });
  return result;
}

async function finishSend<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } finally {
    progress = null;
    notify();
  }
}

/**
 * Sends every draft of the holder that may go by itself: complete, not open in this tab's
 * editor, not refused and changed within the last seven days. It stops at the first draft that
 * gets no answer, so a phone without signal tries once, not once per draft.
 */
export function sendDrafts(): Promise<void> {
  const owner = holder;
  if (!owner) return Promise.resolve();
  return sendEach(claimFor(owner), 'automatic');
}

/** Sends the claim's drafts one after the other under `policy`, until one gets no answer. */
function sendEach(claim: SendClaim, policy: SendPolicy): Promise<void> {
  return enqueue(() =>
    finishSend(async () => {
      for (const draft of await listDraftsOnDevice(claim.owner)) {
        if ((await sendOne(claim, draft.id, policy)) === 'waiting') return;
      }
    }),
  );
}

/** Sends one draft now because the person asked: „Erneut senden“ or a save in the editor. */
export function sendDraft(
  owner: DraftHolder,
  draftId: string,
  /** The draft's last-change time the person's save decided on: another state is never sent. */
  expected: string | null = null,
): Promise<DraftSendOutcome> {
  const claim = claimFor(owner);
  return enqueue(() => finishSend(() => sendOne(claim, draftId, 'person', expected)));
}

/**
 * „Jetzt senden“ before a session ends: the person's drafts of every organization they hold drafts
 * in, the page's organization first, since it is the active one whose drafts the server takes now.
 * In an organization the page did not name, the claim is the session's (SendClaim).
 */
export async function sendDraftsBeforeSessionEnd(person: DraftScope): Promise<void> {
  const page = pageHolder();
  // Read once: a session replaced during one organization's send stops every later one before its upload.
  const generation = todayWipeGeneration();
  const { drafts } = await listDraftsInScopeOnDevice(person);
  const organizations = [...new Set(drafts.map((draft) => draft.organizationId))].sort(
    (left, right) => Number(right === page?.organizationId) - Number(left === page?.organizationId),
  );
  for (const organizationId of organizations) {
    const owner = { userId: person.userId, organizationId };
    const named = page?.userId === owner.userId && page.organizationId === organizationId;
    await sendEach(named ? claimFor(owner) : { owner, generation, byPage: false }, 'session_end');
  }
}

/** How long a turn waits for a draft send in flight: a session end's discard, an editor's online save. */
const TURN_WAIT_MS = 10_000;

/** What `whileNoDraftSend` answers when a send in flight held the turn past TURN_WAIT_MS. */
export const DRAFT_SEND_BUSY = Symbol('draft send busy');

/**
 * Runs `run` while no draft is sent in this tab or, with Web Locks, in any other: the online save of
 * a sealed draft takes this turn, so a session end's discard waits for its answer and its cleanup.
 * Never around a device send of the draft, which takes the turn itself. Answers DRAFT_SEND_BUSY when
 * that send does not end within TURN_WAIT_MS, as a save in a dead spot: `run` then never runs, also
 * not later. A turn that began before the bound always finishes: its answer is the truth.
 */
export async function whileNoDraftSend<T>(run: () => Promise<T>): Promise<T | typeof DRAFT_SEND_BUSY> {
  let started = false;
  let abandoned = false;
  const turn = enqueue(async (): Promise<T | typeof DRAFT_SEND_BUSY> => {
    if (abandoned) return DRAFT_SEND_BUSY;
    started = true;
    return run();
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof DRAFT_SEND_BUSY>((resolve) => {
    timer = setTimeout(() => resolve(DRAFT_SEND_BUSY), TURN_WAIT_MS);
  });
  try {
    if ((await Promise.race([turn, late])) === DRAFT_SEND_BUSY && !started) {
      abandoned = true;
      return DRAFT_SEND_BUSY;
    }
    return await turn;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Deletes the drafts a session end's question showed, in the drafts' turn: the server never gets a
 * draft the person was told is gone. Answers false, having deleted nothing, when a send in flight
 * held the turn past its bound: the question then says so and its „Abbrechen“ keeps the session.
 */
export async function deleteShownDrafts(person: DraftScope, shown: ShownDrafts): Promise<boolean> {
  if ((await whileNoDraftSend(() => deleteShownDraftsOnDevice(person, shown))) === DRAFT_SEND_BUSY)
    return false;
  notify();
  return true;
}

/**
 * Names the person and organization the drafts are sent for, sends now and again on every
 * `online`, and answers the send. The sync runner and the unsent-work seam reach the drafts through
 * registrations.ts; a job page calls this, because the runner loads at the app start only for time.
 */
export function startDraftSync(next: DraftHolder): { send: () => Promise<void> } {
  if (holder && (holder.userId !== next.userId || holder.organizationId !== next.organizationId))
    activeTransfer?.abort();
  holder = next;
  holderGeneration = todayWipeGeneration();
  if (!listening) {
    listening = true;
    window.addEventListener('online', () => {
      const lost = connection;
      connection = new AbortController();
      lost.abort();
      void sendDrafts();
    });
  }
  void sendDrafts();
  return { send: sendDrafts };
}
