import type { ActionResult } from '@/lib/action-result';
import type {
  CreatePhotoCaseInput,
  IssuedPhotoLink,
  PhotoCaseDeletionInput,
  PhotoCaseLinkInput,
} from '@/lib/photo-cases/actions';
import { photoLinkMessage } from '@/lib/photo-cases/link-message';
import { holdWrite } from './held-write-boundary';

// As long as a real link, with a hyphen in its host: it wraps on a phone.
const URL = 'https://muster-app.example.test/fotos#Hq7TnB2xWm9RkLc4VdYp8sJfGz3aNe6uXtKb5rMwQh';
const LINK: IssuedPhotoLink = {
  url: URL,
  message: photoLinkMessage({
    url: URL,
    sender: { name: 'Musterbetrieb Haustechnik GmbH', phone: '0221 5550100' },
    occasion: 'first',
  }),
  address: 'muster-app.example.test/fotos',
  code: 'ACDEFGHJ',
};

async function link(kind: string, input: unknown): Promise<ActionResult<{ link: IssuedPhotoLink }>> {
  const error = await holdWrite(kind, input);
  return error ? { success: false, error } : { success: true, link: LINK };
}

export const createPhotoCase = (input: CreatePhotoCaseInput) => link('create', input);
export const issuePhotoCaseLink = (input: PhotoCaseLinkInput) => link('further-link', input);

export async function deletePhotoCase(input: PhotoCaseDeletionInput): Promise<ActionResult> {
  const error = await holdWrite('delete', input);
  return error ? { success: false, error } : { success: true };
}

export async function withdrawPhotoRequest(input: unknown): Promise<ActionResult> {
  const error = await holdWrite('withdraw', input);
  return error ? { success: false, error } : { success: true };
}

/** The next address of a photo that failed: one colored pixel. */
export const readInBackground = async () => ({
  success: true,
  signedUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAMLCwgAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==',
});

export const useRealtimeRouterRefresh = () => undefined;

// The Anfrage's own dialogs, which the journey of a sent case drives for real (tests/golden/e20.spec.ts).
export const ConvertRequestDialog = () => null;
export const CloseRequestDialog = () => null;
