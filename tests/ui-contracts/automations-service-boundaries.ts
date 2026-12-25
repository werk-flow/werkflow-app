import type { ActionResult } from '@/lib/action-result';
import type { CreatePhotoCaseInput, IssuedPhotoLink, PhotoCaseInput } from '@/lib/photo-cases/actions';
import { holdWrite } from './held-write-boundary';

const LINK: IssuedPhotoLink = {
  url: 'https://app.example.test/fotos#abc',
  message: 'Guten Tag,\n\nbitte schicken Sie uns Fotos:\nhttps://app.example.test/fotos#abc',
  address: 'app.example.test/fotos',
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
