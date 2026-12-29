import { requireNativeModule } from 'expo';

type Stored = {
  protection: string | null;
  excludedFromBackup: boolean;
  /** Whether this build runs only in the simulator, whose disk keeps no protection class and names none. */
  simulator: boolean;
};
type FileProtection = {
  protect: (uri: string) => Promise<void>;
  read: (uri: string) => Promise<Stored>;
};

/** iOS's own name of `completeUntilFirstUserAuthentication`. */
const PROTECTION = 'NSFileProtectionCompleteUntilFirstUserAuthentication';
const native = requireNativeModule<FileProtection>('WerkFlowFileProtection');

/**
 * Gives a file or a folder that exists its protection class and keeps it out of backups, then reads both
 * back. Throws when iOS does not hold them, so nothing counts as saved without its protection.
 */
export async function protect(uri: string): Promise<void> {
  await native.protect(uri);
  const { protection, excludedFromBackup, simulator } = await native.read(uri);
  const isProtected = protection === PROTECTION || (simulator && protection === null);
  if (!isProtected || !excludedFromBackup)
    throw new Error(`${uri} has the protection ${protection}, excluded from backup: ${excludedFromBackup}.`);
}
