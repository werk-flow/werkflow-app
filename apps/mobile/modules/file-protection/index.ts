/**
 * Android needs nothing here: no other app reads the app's own files, the phone encrypts them, and the
 * manifest keeps them out of backups and transfers, which e2e/backup-rules.ts checks on the built app.
 */
export const protect: (uri: string) => Promise<void> = () => Promise.resolve();
