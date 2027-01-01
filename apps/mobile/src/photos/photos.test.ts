import { afterEach, beforeEach, describe, expect, setSystemTime, spyOn, test } from 'bun:test';
import { DOCUMENT_MAX_FILE_SIZE_BYTES } from '@werkflow/contracts/document-limits';
import { documentRegisterPayloadSchema } from '@werkflow/contracts/uploads';
import { ANNA, BEN } from '../session/fixtures';
import { anna, app, ben, JOB, newPhone, quiet } from './fixtures';

const NOW = new Date('2026-12-24T12:00:00.000Z');
beforeEach(() => void setSystemTime(NOW));
afterEach(() => void setSystemTime());

const refusal = (status: number, code: string, outcome = 'rejected'): Response =>
  Response.json({ outcome, code }, { status });
const asked = ({ server }: ReturnType<typeof newPhone>, what: string): number =>
  server.asked.filter((request) => request.what === what).length;

/** Anna on a phone without signal, with one photo saved. */
async function onePhoto() {
  const running = app();
  running.phone.server.reply = () => 'cut';
  await running.signIn('anna');
  const taken = running.picture();
  expect(await running.photos.save(taken)).toBe('on_device');
  await quiet();
  running.phone.server.asked.length = 0;
  return { ...running, taken, id: taken.documentId };
}
/** The same phone after the app ended and started again, with signal. */
async function restarted(phone: ReturnType<typeof newPhone>) {
  phone.server.reply = () => undefined;
  const running = app(phone);
  await running.session.restore();
  await running.client.checkAccess();
  await quiet();
  return running;
}
/** Nothing of a photo is left on the phone, and the server registered it once. */
async function arrivedOnce(running: ReturnType<typeof app>, id: string): Promise<void> {
  expect(running.phone.server.documents).toEqual([id]);
  expect(await running.store.read(anna)).toEqual([]);
  expect(await running.box.read(anna)).toEqual([]);
  expect([...running.phone.disk.kept.keys()]).toEqual([]);
  expect([...running.phone.disk.cache.keys()]).toEqual([]);
}

describe('a photo', () => {
  test('failed conversion never stores or sends the source, and the converted size sets the upload limit', async () => {
    const { phone, photos, picture, store, signIn } = app();
    await signIn('anna');
    phone.files.keep = async () => null;
    expect(await photos.save(picture())).toBe('unsafe_photo');
    phone.files.keep = async (_, name) => {
      phone.disk.kept.set(name, DOCUMENT_MAX_FILE_SIZE_BYTES + 1);
      return DOCUMENT_MAX_FILE_SIZE_BYTES + 1;
    };
    expect(await photos.save(picture())).toBe('too_large');
    expect(phone.disk.kept.size).toBe(0);
    await photos.send();
    expect(await store.read(anna)).toEqual([]);
    expect(phone.disk.cache.size).toBe(0);
    expect(phone.disk.kept.size).toBe(0);
    expect(phone.server.documents).toEqual([]);
  });

  test('counts as saved only once its file and then its row are on the phone', async () => {
    const { phone, store, taken, id } = await onePhoto();
    expect(phone.disk.kept.get(id)).toBe(2_000_000);
    expect(await store.read(anna)).toEqual([
      {
        documentId: id,
        jobId: JOB,
        fileName: 'IMG_1.jpg',
        contentType: 'image/jpeg',
        sizeBytes: 2_000_000,
        takenAt: taken.takenAt,
        state: 'saved',
        reason: null,
        held: false,
      },
    ]);
    // The camera's own copy goes once the app holds the photo.
    expect([...phone.disk.cache.keys()]).toEqual([]);
  });

  test('that a full phone cannot take is not saved, leaves nothing behind, and can be saved again', async () => {
    const { phone, photos, picture, store, signIn } = app();
    phone.server.reply = () => 'cut';
    await signIn('anna');
    const full = () => {
      throw new Error('database or disk is full');
    };
    for (const where of ['file', 'INSERT INTO photos'] as const) {
      const taken = picture();
      phone.disk.meddle = (step) => void (where === 'file' && step === 'keep' && full());
      phone.database.phone.meddle = (sql) => void (sql.startsWith(where) && full());
      expect(await photos.save(taken), where).toBe('not_saved');
      expect([...phone.disk.kept.keys()], where).not.toContain(taken.documentId);
      phone.disk.meddle = () => undefined;
      phone.database.phone.meddle = () => undefined;
      expect(await photos.save(taken), where).toBe('on_device');
      expect(await photos.save(taken), where).toBe('on_device');
      expect(
        (await store.read(anna)).filter(({ documentId }) => documentId === taken.documentId),
      ).toHaveLength(1);
    }
  });

  test('the server would never take is refused before it is stored', async () => {
    const { phone, photos, picture, signIn } = app();
    await signIn('anna');
    expect(await photos.save(picture(DOCUMENT_MAX_FILE_SIZE_BYTES + 1))).toBe('too_large');
    expect(await photos.save(picture(0))).toBe('no_photo');
    expect(await photos.save(picture(1000, 'mp4'))).toBe('no_photo');
    expect(phone.disk.kept.size).toBe(0);
    expect(await photos.save(picture(DOCUMENT_MAX_FILE_SIZE_BYTES))).toBe('on_device');
  });
});

describe('the way to the server', () => {
  test('uploads, registers once and then deletes every copy', async () => {
    const running = app();
    await running.signIn('anna');
    const taken = running.picture();
    await running.photos.save(taken);
    await running.photos.send();
    await quiet();
    await arrivedOnce(running, taken.documentId);
    expect(running.phone.server.envelopes).toMatchObject([
      {
        kind: 'document.register',
        actorUserId: ANNA,
        capturedAt: taken.takenAt,
        payload: { documentId: taken.documentId, jobId: JOB, uploaderId: ANNA, fileName: 'IMG_1.jpg' },
      },
    ]);
  });

  test('stores that bytes may have left before the first one does', async () => {
    const { phone, store, signIn, picture, photos } = app();
    await signIn('anna');
    let stored: unknown;
    phone.disk.transfer = async () => {
      stored = (await store.read(anna)).map(({ state }) => state);
      throw new Error('no connection');
    };
    await photos.save(picture());
    await photos.send();
    expect(stored).toEqual(['uploading']);
  });

  // Where the app may end: before a request arrives, or after the server did its work.
  const breaks = ['POST uploads', 'PUT', 'operations'].flatMap((what) => [
    { what, how: 'cut' as const },
    { what, how: 'lost' as const },
  ]);
  for (const { what, how } of breaks)
    test(`arrives once when the app ends at ${what}, ${how}`, async () => {
      const { phone, photos, id } = await onePhoto();
      phone.server.reply = (request) => (request === what ? how : undefined);
      await photos.send();
      await quiet();
      expect(asked(phone, what)).toBeGreaterThan(0);
      const before = asked(phone, 'PUT');
      const again = await restarted(phone);
      await arrivedOnce(again, id);
      // Bytes that arrived are never sent twice.
      if (what === 'operations' || (what === 'PUT' && how === 'lost'))
        expect(asked(phone, 'PUT')).toBe(before);
    });

  test('a clean-up that broke off goes on after a restart', async () => {
    const { phone, photos, id } = await onePhoto();
    phone.server.reply = () => undefined;
    phone.disk.meddle = (step) => {
      if (step === 'remove') throw new Error('the app ended');
    };
    await photos.send();
    await quiet();
    expect(phone.disk.kept.has(id)).toBe(true);
    phone.disk.meddle = () => undefined;
    await arrivedOnce(await restarted(phone), id);
  });

  test('an address that ended is renewed for the same photo', async () => {
    const running = await onePhoto();
    const { phone, photos, id } = running;
    let puts = 0;
    phone.server.reply = (what) =>
      what === 'PUT' && (puts += 1) === 1 ? new Response(null, { status: 403 }) : undefined;
    await photos.send();
    await quiet();
    expect(asked(phone, 'POST uploads')).toBe(2);
    await arrivedOnce(running, id);
  });

  test('storage that keeps refusing ends the pass and is asked again on the next return', async () => {
    const running = await onePhoto();
    const { phone, photos, store, id, comeBack } = running;
    phone.server.reply = (what) => (what === 'PUT' ? new Response(null, { status: 503 }) : undefined);
    await photos.send();
    await quiet();
    expect(asked(phone, 'PUT')).toBe(2);
    expect((await store.read(anna)).map(({ state }) => state)).toEqual(['uploading']);
    phone.server.reply = () => undefined;
    await comeBack();
    await arrivedOnce(running, id);
  });

  test('bytes the server no longer holds are sent again, on the next trigger and not in a loop', async () => {
    const running = await onePhoto();
    const { phone, photos, id, comeBack } = running;
    phone.server.reply = (what) => {
      const upload = phone.server.uploads.get(id);
      if (what === 'operations' && upload) upload.bytes = null;
      return undefined;
    };
    await photos.send();
    await quiet();
    expect(asked(phone, 'PUT')).toBe(1);
    phone.server.reply = () => undefined;
    await comeBack();
    expect(asked(phone, 'PUT')).toBe(2);
    await arrivedOnce(running, id);
  });

  test('a missing file stops its photo visibly, and the next photo still arrives', async () => {
    const running = await onePhoto();
    const { phone, photos, store, picture, id } = running;
    const next = picture();
    await photos.save(next);
    phone.disk.kept.delete(id);
    phone.server.reply = () => undefined;
    await photos.send();
    await quiet();
    expect(await store.read(anna)).toMatchObject([
      { documentId: id, state: 'stopped', reason: 'file_missing' },
    ]);
    expect(phone.server.documents).toEqual([next.documentId]);
  });

  test('a refusal keeps the photo with its reason and holds nothing else back', async () => {
    for (const where of ['POST uploads', 'operations'] as const) {
      const { phone, photos, store, box, picture, id } = await onePhoto();
      const next = picture();
      await photos.save(next);
      let first = true;
      phone.server.reply = (what) => {
        if (what !== where || !first) return undefined;
        first = false;
        return where === 'operations'
          ? Response.json({ results: [{ operationId: id, outcome: 'rejected', code: 'not_found' }] })
          : refusal(404, 'not_found');
      };
      await photos.send();
      await quiet();
      expect(await store.read(anna), where).toMatchObject([
        { documentId: id, state: 'stopped', reason: 'not_found' },
      ]);
      expect(phone.disk.kept.has(id), where).toBe(true);
      expect(await box.read(anna), where).toEqual([]);
      expect(phone.server.documents, where).toEqual([next.documentId]);
    }
  });

  test('photos whose transfer always breaks off hold no other one back', async () => {
    const { phone, photos, store, picture, comeBack, id } = await onePhoto();
    const others = [picture(), picture(), picture()];
    for (const other of others) await photos.save(other);
    // Finish the offline passes triggered by saving before testing a single connected pass.
    await photos.send();
    const [second, third, fourth] = others.map(({ documentId }) => documentId);
    const tried: string[] = [];
    phone.disk.transfer = (_, name) => {
      tried.push(name);
      return name === third || name === fourth
        ? undefined
        : Promise.reject(new Error('the connection broke'));
    };
    phone.server.reply = () => undefined;
    await photos.send();
    await quiet();
    // Two in a row speak for the connection, so the pass ends there.
    expect(tried).toEqual([id, String(second)]);
    // The next pass begins with those that had no turn yet.
    await comeBack();
    expect(phone.server.documents).toEqual([String(third), String(fourth)]);
    expect((await store.read(anna)).map(({ documentId, state }) => [documentId, state])).toEqual([
      [id, 'uploading'],
      [String(second), 'uploading'],
    ]);
  });

  test('one transfer that broke off leaves the pass to the next photo', async () => {
    const { phone, photos, picture, id } = await onePhoto();
    const next = picture();
    await photos.save(next);
    phone.disk.transfer = (_, name) => (name === id ? Promise.reject(new Error('unreadable')) : undefined);
    phone.server.reply = () => undefined;
    await photos.send();
    await quiet();
    expect(phone.server.documents).toEqual([next.documentId]);
  });

  test('goes out under a name the database can hold, also where the length limit cuts an emoji in half', async () => {
    const { phone, photos, cached, signIn } = app();
    await signIn('anna');
    // The length limit cuts the first name inside its emoji, and the new ending cuts the second one there.
    for (const name of [
      `${'a'.repeat(254)}😀`,
      `${'a'.repeat(249)}😀`,
      'Heizraum\u0000.jpg',
      'Heizraum 😀.jpg',
    ]) {
      const taken = photos.take(
        { owner: anna, reportId: crypto.randomUUID(), jobId: JOB },
        { ...cached(), name },
      );
      if (!taken) throw new Error('Photo capture blocked');
      expect(await photos.save({ ...taken, reportId: null })).toBe('on_device');
    }
    await photos.send();
    await quiet();
    expect(phone.server.documents).toHaveLength(4);
    const names = phone.server.envelopes.map(
      ({ payload }) => documentRegisterPayloadSchema.parse(payload).fileName,
    );
    expect(names).toEqual([`${'a'.repeat(250)}.jpg`, 'Foto.jpg', 'Foto.jpg', 'Heizraum 😀.jpg']);
  });

  test('that waits under a name the database cannot hold is refused, stays readable and holds no other back', async () => {
    const first = await onePhoto();
    const { phone, picture, photos, id } = first;
    const other = picture();
    await photos.save(other);
    // An earlier app version kept such a name.
    phone.database.phone.file?.sqlite.run(
      "UPDATE photos SET file_name = 'IMG' || char(0) || '.jpg' WHERE document_id = ?",
      [id],
    );
    const next = await restarted(phone);
    expect(phone.server.documents).toEqual([other.documentId]);
    expect(await next.store.read(anna)).toMatchObject([
      { documentId: id, state: 'stopped', reason: 'invalid' },
    ]);
    expect(await next.box.read(anna)).toEqual([]);
  });

  test('a photo the server registered already is done, not refused', async () => {
    const running = await onePhoto();
    const { phone, photos, id } = running;
    phone.server.uploads.set(id, { owner: ANNA, bytes: 1, registered: true });
    phone.server.documents.push(id);
    phone.server.reply = () => undefined;
    await photos.send();
    await quiet();
    expect(asked(phone, 'PUT')).toBe(0);
    await arrivedOnce(running, id);
  });

  test('nothing is sent from the background', async () => {
    const { phone, session, photos } = await onePhoto();
    phone.server.reply = () => undefined;
    session.setForeground(false);
    await photos.send();
    await quiet();
    expect(phone.server.asked).toEqual([]);
  });
});

describe('a shared phone', () => {
  test('keeps an unsent photo over a sign-out, and no other session uploads or registers it', async () => {
    const running = await onePhoto();
    const { phone, session, signIn, store, id } = running;
    session.signOutHere();
    await quiet();
    phone.server.reply = () => undefined;
    await signIn('ben');
    await running.comeBack();
    expect(phone.server.asked).toEqual([]);
    expect(await store.read(ben)).toEqual([]);
    expect(await store.read(anna)).toMatchObject([{ documentId: id, state: 'saved' }]);
    expect(phone.disk.kept.has(id)).toBe(true);
    session.signOutHere();
    await quiet();
    await signIn('anna');
    await arrivedOnce(running, id);
    expect(phone.server.asked.filter(({ bearer }) => bearer === BEN)).toEqual([]);
  });

  test('keeps an uploaded photo that is not registered for its own person', async () => {
    const running = await onePhoto();
    const { phone, session, photos, box, signIn, id } = running;
    phone.server.reply = (what) => (what === 'operations' ? 'cut' : undefined);
    await photos.send();
    await quiet();
    expect((await box.read(anna)).map(({ operationId }) => operationId)).toEqual([id]);
    phone.server.reply = () => undefined;
    session.signOutHere();
    await signIn('ben');
    expect(phone.server.documents).toEqual([]);
    session.signOutHere();
    await signIn('anna');
    await arrivedOnce(running, id);
  });

  test('an unreadable photo does not block the next transfer', async () => {
    const { phone, photos, picture, id, store } = await onePhoto();
    const next = picture();
    await photos.save(next);
    await quiet();
    const size = phone.files.size;
    phone.files.size = async (name) => {
      if (name === id) throw new Error('unreadable');
      return size(name);
    };
    phone.server.reply = () => undefined;
    await photos.send();
    expect(phone.server.documents).toEqual([next.documentId]);
    await photos.tidy();
    expect(await store.read(anna)).toMatchObject([{ documentId: id, state: 'saved' }]);
    phone.files.size = size;
    await photos.send();
    expect(phone.server.documents).toEqual([next.documentId, id]);
  });

  test('a stalled PUT releases the pass after 30 minutes, also on a phone whose clock is ahead', async () => {
    const { phone, photos, picture, id } = await onePhoto();
    const next = picture();
    await photos.save(next);
    await quiet();
    const late = Promise.withResolvers<number>();
    let aborted = false;
    phone.server.reply = () => undefined;
    phone.disk.transfer = (signal, name) => {
      if (name !== id) return undefined;
      signal.addEventListener('abort', () => (aborted = true));
      return late.promise;
    };
    setSystemTime(new Date(NOW.getTime() + 31 * 60 * 1000));
    const timers = spyOn(globalThis, 'setTimeout');
    try {
      const pass = photos.send();
      await quiet();
      const [expire] = timers.mock.calls.find(([, delay]) => delay === 30 * 60 * 1000) ?? [];
      if (typeof expire !== 'function') throw new Error('No transfer deadline');
      expire();
      await pass;
      expect(aborted).toBe(true);
      expect(phone.server.documents).toEqual([next.documentId]);
    } finally {
      timers.mockRestore();
      late.resolve(500);
      await quiet();
    }
  });

  test('ends a transfer with the session, and its late answer changes nothing', async () => {
    const running = await onePhoto();
    const { phone, session, photos, store, signIn, id } = running;
    const late = Promise.withResolvers<number>();
    let aborted = false;
    phone.server.reply = () => undefined;
    phone.disk.transfer = (signal) => {
      signal.addEventListener('abort', () => (aborted = true));
      return late.promise;
    };
    void photos.send();
    await quiet();
    session.signOutHere();
    await signIn('ben');
    expect(aborted).toBe(true);
    late.resolve(200);
    await quiet();
    expect(await store.read(anna)).toMatchObject([{ documentId: id, state: 'uploading' }]);
    expect(phone.server.documents).toEqual([]);
  });

  test('ends a transfer when an update is required, and its late answer changes nothing', async () => {
    const running = await onePhoto();
    const { phone, session, photos, store, id } = running;
    const late = Promise.withResolvers<number>();
    let aborted = false;
    phone.server.reply = () => undefined;
    phone.disk.transfer = (signal) => {
      signal.addEventListener('abort', () => (aborted = true));
      return late.promise;
    };
    void photos.send();
    await quiet();
    const binding = session.binding();
    if (!binding) throw new Error('No session');
    session.checked(binding, 'outdated');
    expect(aborted).toBe(true);
    late.resolve(200);
    await quiet();
    expect(await store.read(anna)).toMatchObject([{ documentId: id, state: 'uploading' }]);
    expect(phone.server.documents).toEqual([]);
  });

  test('keeps the photo of a person who lost access, and sends nothing of it', async () => {
    const { phone, session, client, store, id } = await onePhoto();
    phone.server.reply = () => undefined;
    phone.server.members.delete(ANNA);
    await client.checkAccess();
    await quiet();
    expect(session.state()).toMatchObject({ status: 'signedOut', reason: 'no_membership' });
    expect(phone.server.asked).toEqual([]);
    expect(await store.read(anna)).toMatchObject([{ documentId: id, state: 'saved' }]);
    expect(phone.disk.kept.has(id)).toBe(true);
  });

  test('says when only the job is no longer theirs', async () => {
    const { phone, photos, store, id } = await onePhoto();
    phone.server.reply = (what) => (what === 'POST uploads' ? refusal(403, 'forbidden') : undefined);
    await photos.send();
    await quiet();
    expect(await store.read(anna)).toMatchObject([{ documentId: id, state: 'stopped', reason: 'forbidden' }]);
    expect(phone.disk.kept.has(id)).toBe(true);
  });
});

describe('the clean-up', () => {
  test('deletes a file no row names, and never one of a photo that waits, whoever is signed in', async () => {
    const { phone, session, signIn, id, photos } = await onePhoto();
    phone.disk.kept.set('left-over', 5);
    session.signOutHere();
    await signIn('ben');
    await photos.tidy();
    expect([...phone.disk.kept.keys()]).toEqual([id]);
  });

  test('forgets no photo the server does not have', async () => {
    const { store, id } = await onePhoto();
    await store.forget(id);
    expect(await store.read(anna)).toMatchObject([{ documentId: id }]);
  });

  test('deletes nothing while the store does not say what waits', async () => {
    const { phone, id } = await onePhoto();
    // A backup of another phone: the file is there and its key is not.
    phone.database.phone.key = null;
    const again = app(phone);
    await again.photos.tidy();
    expect([...phone.disk.kept.keys()]).toEqual([id]);
  });
});

test('cleanup retries deletion of the original after registration and a restart', async () => {
  const running = app();
  await running.signIn('anna');
  const { phone, photos, picture } = running;
  const taken = picture();
  phone.disk.meddle = (step) => {
    if (step === 'removeSource') throw new Error('device busy');
  };
  expect(await photos.save(taken)).toBe('on_device');
  await photos.send();
  await quiet();
  expect(phone.server.documents).toEqual([taken.documentId]);
  expect(phone.disk.cache.size).toBe(1);
  phone.disk.meddle = () => undefined;
  const again = await restarted(phone);
  await again.photos.tidy();
  await arrivedOnce(again, taken.documentId);
});

test('a ticket for a different photo or media type cannot send any bytes', async () => {
  for (const mismatch of [{ documentId: JOB }, { contentType: 'image/png' }]) {
    const { phone, photos, id, store } = await onePhoto();
    phone.server.reply = () =>
      Response.json({
        documentId: id,
        contentType: 'image/jpeg',
        uploadUrl: 'https://storage.example.test/unrelated',
        expiresAt: '2026-12-24T12:30:00.000Z',
        ...mismatch,
      });
    await photos.send();
    expect(asked(phone, 'PUT')).toBe(0);
    expect(await store.read(anna)).toMatchObject([{ documentId: id, state: 'saved' }]);
  }
});

test('a different registered document cannot release the only copy of this photo', async () => {
  const { phone, photos, id, store } = await onePhoto();
  phone.server.reply = (what) => (what === 'PUT' ? 'cut' : undefined);
  await photos.send();
  phone.server.reply = () => Response.json({ documentId: JOB, state: 'registered' });
  await photos.send();
  expect(phone.disk.kept.has(id)).toBe(true);
  expect(await store.read(anna)).toMatchObject([{ documentId: id, state: 'uploading' }]);
});

test('going into the background while getting a ticket starts no transfer', async () => {
  const { phone, photos, session, comeBack } = await onePhoto();
  phone.server.reply = (what) => {
    if (what === 'POST uploads') session.setForeground(false);
    return undefined;
  };
  await photos.send();
  expect(asked(phone, 'PUT')).toBe(0);
  phone.server.reply = () => undefined;
  await comeBack();
  expect(asked(phone, 'PUT')).toBe(1);
});

test('an update blocks new photos while a photo already taken can still be saved', async () => {
  const { session, photos, picture, signIn } = app();
  await signIn('anna');
  const taken = picture();
  const binding = session.binding();
  if (!binding) throw new Error('No session');
  session.checked(binding, 'outdated');
  expect(
    photos.take({ owner: anna, jobId: JOB, reportId: crypto.randomUUID() }, { uri: 'file:///cache/new.jpg' }),
  ).toBeNull();
  expect(await photos.save(taken)).toBe('on_device');
});
