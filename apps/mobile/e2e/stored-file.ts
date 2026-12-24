import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { adb, deviceStates, output } from './devices.ts';
import { STORED_CUSTOMER } from './stand-in.ts';

// Proves on the built app that its store is encrypted: it reads the files from the phone, as somebody
// who opens a lost one would. A build without SQLCipher ignores the key and writes plain text.

/** The name in src/store/phone-database.ts. SQLite puts a journal or a write-ahead log beside it. */
const FILE_NAME = 'werkflow.db';
/** How every SQLite file starts that is not encrypted. */
const PLAIN_HEADER = 'SQLite format 3\0';

type Files = Readonly<Record<string, Uint8Array>>;

/** Why `files` do not prove an encrypted store that holds the stand-in's day. */
export function storedFileProblems(files: Files): string[] {
  const problems = Object.entries(files).flatMap(([name, bytes]) => {
    const content = Buffer.from(bytes);
    return [
      ...(content.includes(PLAIN_HEADER) ? [`${name} is a plain SQLite file`] : []),
      ...(content.includes(STORED_CUSTOMER) ? [`${name} shows a customer's name`] : []),
    ];
  });
  return files[FILE_NAME]?.length ? problems : [...problems, `${FILE_NAME} is missing or empty`];
}

/** How long an emulator may take to come back as root. */
const ROOT_WAIT_MS = 30_000;

/**
 * Makes the device's adb root. That restarts it, and `adb wait-for-device` can still see the old connection
 * and end before the device goes offline. So this waits for a shell that answers as root.
 */
export async function becomeRoot(id: string, run: typeof adb = adb): Promise<void> {
  run('-s', id, 'root');
  const end = performance.now() + ROOT_WAIT_MS;
  for (;;) {
    let last: unknown = 'its shell is not root';
    try {
      if (run('-s', id, 'shell', 'id', '-u') === '0') return;
    } catch (error) {
      last = error;
    }
    if (performance.now() > end)
      throw new Error(`${id} did not come back as root. Now: ${deviceStates()}. Last: ${String(last)}`);
    await Bun.sleep(200);
  }
}

/** The store's files on an Android device whose adb may become root: the pinned emulator, not a phone from a shop. */
export async function androidStoredFiles(id: string, applicationId: string): Promise<Files> {
  await becomeRoot(id);
  const folder = `/data/user/0/${applicationId}/files`;
  const names = adb('-s', id, 'shell', 'ls', folder).split(/\s+/);
  return Object.fromEntries(
    names
      .filter((name) => name.startsWith(FILE_NAME))
      .map((name) => [
        name,
        Buffer.from(adb('-s', id, 'shell', 'base64', '-w', '0', `${folder}/${name}`), 'base64'),
      ]),
  );
}

/** The store's files on a simulator, whose folders lie on this Mac. */
export function iosStoredFiles(id: string, applicationId: string): Files {
  const folder = join(
    output('xcrun', ['simctl', 'get_app_container', id, applicationId, 'data']),
    'Documents',
  );
  return Object.fromEntries(
    readdirSync(folder)
      .filter((name) => name.startsWith(FILE_NAME))
      .map((name) => [name, readFileSync(join(folder, name))]),
  );
}
