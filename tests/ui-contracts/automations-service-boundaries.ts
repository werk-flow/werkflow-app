import type { ActionResult } from '@/lib/action-result';
import type { CreatePhotoCaseInput, IssuedPhotoLink, PhotoCaseInput } from '@/lib/photo-cases/actions';
import { photoLinkMessage } from '@/lib/photo-cases/link-message';
import { holdWrite } from './held-write-boundary';

// As long as a real link, with a hyphen in its host: it wraps on a phone.
const URL = 'https://muster-app.example.test/fotos#Hq7TnB2xWm9RkLc4VdYp8sJfGz3aNe6uXtKb5rMwQh';
const LINK: IssuedPhotoLink = {
  url: URL,
  message: photoLinkMessage({
    url: URL,
    sender: { name: 'Musterbetrieb Haustechnik GmbH', phone: '0221 5550100' },
    further: false,
  }),
  address: 'muster-app.example.test/fotos',
  code: 'ACDEFGHJ',
};

async function link(kind: string, input: unknown): Promise<ActionResult<{ link: IssuedPhotoLink }>> {
  const error = await holdWrite(kind, input);
  return error ? { success: false, error } : { success: true, link: LINK };
}

export const createPhotoCase = (input: CreatePhotoCaseInput) => link('create', input);
export const issuePhotoCaseLink = (input: PhotoCaseInput) => link('further-link', input);

export async function deletePhotoCase(input: PhotoCaseInput): Promise<ActionResult> {
  const error = await holdWrite('delete', input);
  return error ? { success: false, error } : { success: true };
}

export const useRealtimeRouterRefresh = () => undefined;
