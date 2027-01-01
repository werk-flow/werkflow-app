import { expect, test } from 'bun:test';

import {
  readAttachments,
  removalRefusal,
  restoreAttachments,
  writeAttachments,
} from '@/components/ki/attachment-drafts';
import type { AiUploadedFile } from '@/lib/ai/files/types';

const MEGABYTE = 1024 * 1024;

const upload = (index: number, sizeBytes: number): AiUploadedFile => ({
  fileId: `00000000-0000-4000-8000-00000000000${index}`,
  name: `Lieferschein ${index}.pdf`,
  mimeType: 'application/pdf',
  sizeBytes,
  pages: 1,
});

for (const { cap, sizeBytes, sent, restored, reason } of [
  { cap: 'five files', sizeBytes: 2048, sent: 5, restored: 4, reason: 'höchstens 5 Dateien' },
  { cap: '25 MB', sizeBytes: 10 * MEGABYTE, sent: 2, restored: 1, reason: 'höchstens 25 MB' },
]) {
  test(`a refused message's files come back only up to ${cap}, counting a file added meanwhile`, () => {
    const draft = `ki-attachment-drafts.test:${cap}`;
    const message = Array.from({ length: sent }, (_, index) => upload(index + 1, sizeBytes));
    const added = upload(9, sizeBytes);
    writeAttachments(draft, [added]);

    restoreAttachments(draft, message);

    expect(readAttachments(draft)).toEqual([...message.slice(0, restored), added]);
    expect(removalRefusal(draft)).toContain(reason);
  });
}
