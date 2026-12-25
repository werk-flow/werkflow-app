// Checks an invoice in the folder it is started in, and logs the failure as the callers do. A process of
// its own, because the check reads its rules once per process, from the working directory.
import { logError } from '@/lib/logging';
import { checkEn16931, En16931CheckError } from '@/lib/invoicing/check-en16931';

await checkEn16931('<Invoice/>').catch((error: unknown) => {
  if (!(error instanceof En16931CheckError)) throw error;
  logError('rule check unavailable', error.cause);
});
