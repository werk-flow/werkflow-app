import type { CustomerActions, CustomerPhotoName } from './customer-client';
import type { UnsettledPhoto } from './customer-draft';
import { photoFailure, type PhotoRemedy } from './customer-messages';
import { FURTHER_TOPIC, type PhotoFileTopic } from './customer-motifs';
import { flawOf, type PhotoFlaw, type PhotoVerdict } from './photo-check';

// The photos of one case on the customer's page. For each motif the page keeps what the customer wants, a picture or
// none, and runs one call at a time towards it. A new wish waits for the running call, then the latest one counts.

/** One photo of the page. Its picture stays on the phone: after a reload only the tick is left. */
export type CustomerPhoto = CustomerPhotoName & {
  /** `uploading` also while it waits for the call before it. */
  state: 'uploading' | 'stored' | 'failed';
  /** Redraws the chosen file; null when this phone cannot. */
  read?: () => Promise<Blob | null>;
  picture?: Blob;
  error?: string | undefined;
  /** What helps after a failure. It stays with its reason during another try, so nothing on the page moves. */
  remedy?: PhotoRemedy | undefined;
  /** When it failed on this page, on the clock of `performance.now()`. Unset when a reload interrupted it. */
  failedAt?: number;
  /** The first check of this motif: it runs, or what it said. Unset for a photo the page says nothing about. */
  check?: 'running' | PhotoVerdict | undefined;
  /** When the check answered, on the same clock. */
  checkedAt?: number;
  /** The customer saw the request for a better photo and went on. */
  declined?: boolean;
};

/** Words have to stand this long before a press counts as an answer to them: a finger may be on its way already. */
export const READ_MS = 1000;

type Motif = Pick<CustomerPhotoName, 'topic' | 'slot'>;
export type PhotoProgress = CustomerPhoto['state'] | 'removing' | 'undeleted' | 'none';
type Wish = {
  photo?: CustomerPhoto | undefined;
  /** The photos the server holds or may hold: a lost answer does not say. */
  held: readonly CustomerPhotoName[];
  /** Why the last call to remove a photo failed: the server still holds it. */
  undeleted?: string | undefined;
  /** Whether a call to remove a photo runs. */
  removing?: boolean;
};

const keyOf = ({ topic, slot }: Motif): string => `${topic}/${slot}`;

const photoNameOf = ({ id, topic, slot }: CustomerPhotoName): CustomerPhotoName => ({ id, topic, slot });
const withoutPhoto = (photos: readonly CustomerPhotoName[], id: string | undefined): CustomerPhotoName[] =>
  photos.filter((photo) => photo.id !== id);

/** What the page starts with: the photos the server lists, and what a reload interrupted: uploads and removals. */
function firstWishes(
  stored: readonly CustomerPhotoName[],
  unsettled: readonly UnsettledPhoto[],
): Map<string, Wish> {
  const wishes = new Map<string, Wish>(
    stored.map((photo) => [keyOf(photo), { photo: { ...photo, state: 'stored' }, held: [photo] }]),
  );
  for (const { wanted, ...photo } of unsettled) {
    const before: Wish = wishes.get(keyOf(photo)) ?? { held: [] };
    // The upload had arrived after all.
    if (wanted && before.photo?.id === photo.id) continue;
    const held = [...withoutPhoto(before.held, photo.id), photo];
    if (wanted) {
      const interrupted = { ...photo, state: 'failed', ...photoFailure('photo_interrupted', false) } as const;
      wishes.set(keyOf(photo), { ...before, photo: interrupted, held });
    } else if (before.photo?.id === photo.id) wishes.set(keyOf(photo), { held, undeleted: 'unavailable' });
    // The removal may have arrived, but so may a late upload: it is removed once more before sending.
    else wishes.set(keyOf(photo), { ...before, held });
  }
  return wishes;
}

/** What the server cannot tell after a reload: photos that have not arrived, and held ones nobody wants. */
export const unsettledOf = (wishes: ReadonlyMap<string, Wish>): UnsettledPhoto[] =>
  [...wishes.values()].flatMap(({ photo, held }) => [
    ...(photo && photo.state !== 'stored' ? [{ ...photoNameOf(photo), wanted: true }] : []),
    ...withoutPhoto(held, photo?.id).map((name) => ({ ...name, wanted: false })),
  ]);

export class PhotoWishes {
  private wishes: ReadonlyMap<string, Wish>;
  private readonly listeners = new Set<() => void>();
  private readonly running = new Map<string, Promise<void>>();
  /** The motifs that were asked for again: their next photo is taken as it is. */
  private readonly asked = new Set<string>();

  constructor(
    private readonly token: string,
    stored: readonly CustomerPhotoName[],
    unsettled: readonly UnsettledPhoto[],
    private readonly actions: Pick<CustomerActions, 'storePhoto' | 'removePhoto' | 'checkPhoto'>,
  ) {
    this.wishes = firstWishes(stored, unsettled);
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly read = (): ReadonlyMap<string, Wish> => this.wishes;

  photoOf(motif: Motif): CustomerPhoto | undefined {
    return this.wishOf(keyOf(motif)).photo;
  }
  /** Whether the customer took a photo back and the last call to remove it failed. */
  undeletedOf(motif: Motif): boolean {
    return this.wishOf(keyOf(motif)).undeleted !== undefined;
  }
  /** Whether another photo has to go elsewhere: one is here, or a call to remove one runs or failed. */
  isTaken(motif: Motif): boolean {
    const { photo, removing } = this.wishOf(keyOf(motif));
    return photo !== undefined || removing === true || this.undeletedOf(motif);
  }
  /** Where the motif's photo stands; without one, whether the server still holds what the customer took back. */
  progressOf(motif: Motif): PhotoProgress {
    const { photo, held, undeleted, removing } = this.wishOf(keyOf(motif));
    if (photo) return photo.state;
    if (held.length === 0) return 'none';
    return undeleted === undefined || removing ? 'removing' : 'undeleted';
  }
  /** The photos of the topic the customer wants and the server has not confirmed. */
  missingOf(topic: PhotoFileTopic): CustomerPhoto[] {
    return [...this.wishes.values()].flatMap(({ photo }) =>
      photo?.topic === topic && photo.state !== 'stored' ? [photo] : [],
    );
  }

  /** Why a better photo of the motif is asked for, until the customer saw that and went on. */
  openRequestOf(motif: Motif): PhotoFlaw | null {
    const { photo } = this.wishOf(keyOf(motif));
    return !photo?.check || photo.check === 'running' || photo.declined ? null : flawOf(photo.check);
  }
  /** The customer goes on from the motif's step, which opened at `openedAt`: an earlier answer stands since then. */
  goOn(motif: Motif, openedAt: number): void {
    const { photo } = this.wishOf(keyOf(motif));
    if (!photo || !this.openRequestOf(motif)) return;
    if (performance.now() - Math.max(openedAt, photo.checkedAt ?? 0) >= READ_MS)
      this.changePhoto(keyOf(motif), photo.id, { declined: true });
  }

  /** Whether nothing can be sent as things stand: a photo is lost that is not in `left`, or a removal failed. */
  isHeldBack(topic: PhotoFileTopic, left: readonly string[]): boolean {
    return [...this.wishes].some(([key, { photo, undeleted, removing }]) => {
      if (!key.startsWith(`${topic}/`) || photo?.state === 'uploading') return false;
      return (
        (undeleted !== undefined && !removing) || (photo?.state === 'failed' && !left.includes(photo.id))
      );
    });
  }

  choose(motif: Motif, read: () => Promise<Blob | null>): void {
    this.want(motif, { ...motif, id: crypto.randomUUID(), state: 'uploading', read });
  }
  remove(motif: Motif): void {
    this.want(motif, undefined);
  }
  retry(photo: CustomerPhoto): void {
    if (photo.state === 'failed' && photo.remedy === 'retry')
      this.want(photo, { ...photo, state: 'uploading' });
  }
  /** The server misses a photo it had: each one of the topic is sent again, or chosen again where its picture is gone. */
  lose(topic: PhotoFileTopic): void {
    for (const [key, { photo }] of this.wishes) {
      if (photo?.topic !== topic || photo.state !== 'stored') continue;
      const failure = photoFailure(photo.picture ? 'unavailable' : 'photo_interrupted', false);
      this.changePhoto(key, photo.id, { state: 'failed', failedAt: performance.now(), ...failure });
    }
  }
  /** Repeats what the lost connection stopped: an upload, or a removal. */
  readonly reconnect = (): void => {
    for (const [key, { photo, undeleted }] of this.wishes) {
      if (photo) this.retry(photo);
      if (undeleted) this.start(key);
    }
  };
  /**
   * Repeats the removals that failed and waits until no call of the topic runs, also one that starts meanwhile. The
   * reason when the server may still hold a photo nobody wants.
   */
  async settle(topic: PhotoFileTopic): Promise<string | null> {
    const keys = [...this.wishes.keys()].filter((key) => key.startsWith(`${topic}/`));
    keys.forEach((key) => this.start(key));
    await this.quiet(keys);
    return keys.map((key) => this.wishOf(key).undeleted).find((reason) => reason !== undefined) ?? null;
  }
  private async quiet(keys: readonly string[]): Promise<void> {
    const calls = keys.flatMap((key) => this.running.get(key) ?? []);
    if (calls.length === 0) return;
    await Promise.all(calls);
    return this.quiet(keys);
  }

  private wishOf(key: string): Wish {
    return this.wishes.get(key) ?? { held: [] };
  }
  private change(key: string, changes: Partial<Wish>): void {
    this.wishes = new Map(this.wishes).set(key, { ...this.wishOf(key), ...changes });
    this.listeners.forEach((listener) => listener());
  }
  private want(motif: Motif, photo: CustomerPhoto | undefined): void {
    this.change(keyOf(motif), { photo });
    this.start(keyOf(motif));
  }
  private start(key: string): void {
    if (this.running.has(key)) return;
    const run = this.work(key).finally(() => this.running.delete(key));
    this.running.set(key, run);
  }

  /** Goes on until the server holds nothing but the photo the customer wants, or a removal fails. */
  private async work(key: string): Promise<void> {
    const { photo, held } = this.wishOf(key);
    if (photo?.state === 'uploading') {
      await this.upload(key, photo);
      return this.work(key);
    }
    const [unwanted] = withoutPhoto(held, photo?.id);
    if (!unwanted) return;
    this.change(key, { removing: true });
    const answer = await this.actions.removePhoto(this.token, unwanted.id);
    if (answer.success)
      this.change(key, { held: withoutPhoto(held, unwanted.id), undeleted: undefined, removing: false });
    else this.change(key, { undeleted: answer.error, removing: false });
    if (answer.success || this.wishOf(key).photo?.state === 'uploading') await this.work(key);
  }

  private async upload(key: string, photo: CustomerPhoto): Promise<void> {
    const wanted = () => this.wishOf(key).photo?.id === photo.id;
    const show = (changes: Partial<CustomerPhoto>) => {
      if (wanted()) this.change(key, { photo: { ...photo, ...changes } });
    };
    const picture = photo.picture ?? (await photo.read?.());
    if (!wanted()) return;
    const failed = (code: string, again: boolean) =>
      ({ state: 'failed', failedAt: performance.now(), ...photoFailure(code, again) }) as const;
    if (!picture) return show(failed('photo_unreadable', false));
    show({ picture });
    const name = photoNameOf(photo);
    this.change(key, { held: [...withoutPhoto(this.wishOf(key).held, name.id), name] });
    const answer = await this.actions.storePhoto(this.token, name, picture);
    if (answer.success) {
      // The server put it in the place of the motif's last one.
      this.change(key, { held: [name], undeleted: undefined });
      show({ picture, state: 'stored', error: undefined, remedy: undefined });
      // Nothing waits for it: not the next call, and not the sending. What the office asked for later nobody checks.
      if (wanted() && name.topic !== FURTHER_TOPIC) void this.check(key, name);
    } else show({ picture, ...failed(answer.error, photo.remedy === 'retry') });
  }
  /** Has a stored photo checked. An answer to a photo that was replaced or removed meanwhile says nothing. */
  private async check(key: string, { id }: CustomerPhotoName): Promise<void> {
    const isFirst = !this.asked.has(key);
    if (isFirst) this.changePhoto(key, id, { check: 'running' });
    const verdict = await this.actions.checkPhoto(this.token, id);
    if (!isFirst || this.wishOf(key).photo?.id !== id) return;
    if (flawOf(verdict)) this.asked.add(key);
    this.changePhoto(key, id, { check: verdict, checkedAt: performance.now() });
  }
  private changePhoto(key: string, id: string, changes: Partial<CustomerPhoto>): void {
    const { photo } = this.wishOf(key);
    if (photo?.id === id) this.change(key, { photo: { ...photo, ...changes } });
  }
}
