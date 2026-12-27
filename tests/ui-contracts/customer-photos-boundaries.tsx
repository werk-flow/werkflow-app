import { PhotoLinkPage } from '@/components/fotos/photo-link-page';
import type { CustomerActions } from '@/lib/photo-cases/customer-client';
import type { PhotoVerdict } from '@/lib/photo-cases/photo-check';
import { holdWrite } from './held-write-boundary';

const BUSINESS = { name: 'Musterbetrieb Haustechnik GmbH', phone: '0221 5550100' };

/** Two photos upload at once, and the gate answers only the newest call: `contract-photo-answered` answers one by its id. */
const answeredByName = (id: string) =>
  new Promise<string | null>((resolve) => {
    const answer = (event: Event) => {
      if (!(event instanceof CustomEvent) || event.detail.id !== id) return;
      window.removeEventListener('contract-photo-answered', answer);
      resolve(event.detail.error);
    };
    window.addEventListener('contract-photo-answered', answer);
  });

/**
 * A check answers at once that it is missing. While the document carries `data-held-checks`, it waits until
 * `contract-photo-checked` names its photo's id and the verdict.
 */
const photoVerdict = (id: string) =>
  new Promise<PhotoVerdict>((resolve) => {
    if (document.documentElement.dataset.heldChecks === undefined) return resolve(null);
    const answer = (event: Event) => {
      if (!(event instanceof CustomEvent) || event.detail.id !== id) return;
      window.removeEventListener('contract-photo-checked', answer);
      // Tells the spec that this check was asked for.
      event.preventDefault();
      resolve(event.detail.verdict);
    };
    window.addEventListener('contract-photo-checked', answer);
  });

/** The calls of the page, each held until the spec answers it; `sent` answers for a case that had already arrived. */
const actions: CustomerActions = {
  open: async (token) => {
    const error = await holdWrite('open', { token });
    if (error === 'photo_link_invalid') return { success: true, link: { state: 'invalid' } };
    if (error === 'sent') return { success: true, link: { state: 'received', business: BUSINESS } };
    // `photo` opens a link whose customer already added the first photo of a heating, `without_phone` one of a business
    // whose number the page does not know.
    if (error && error !== 'photo' && error !== 'without_phone') return { success: false, error };
    const business = error === 'without_phone' ? { ...BUSINESS, phone: null } : BUSINESS;
    const photos = error === 'photo' ? [{ id: 'kept', topic: 'heizung' as const, slot: 'geraet' }] : [];
    return { success: true, link: { state: 'ready', business, photos } };
  },
  redeem: async (code, attemptKey) => {
    const error = await holdWrite('redeem', { code, attemptKey });
    return error ? { success: false, error } : { success: true, token: 'fromCode' };
  },
  send: async (token, entry) => {
    const error = await holdWrite('send', { token, ...entry });
    if (error === 'sent') return { success: true, repeated: true };
    return error ? { success: false, error } : { success: true, repeated: false };
  },
  storePhoto: async (_token, { id, ...motif }, picture) => {
    const { width, height } = await createImageBitmap(picture);
    const error = await Promise.race([
      holdWrite('storePhoto', { id, ...motif, type: picture.type, width, height }),
      answeredByName(id),
    ]);
    return error ? { success: false, error } : { success: true };
  },
  removePhoto: async (_token, id) => {
    const error = await holdWrite('removePhoto', { id });
    return error ? { success: false, error } : { success: true };
  },
  checkPhoto: (_token, id) => photoVerdict(id),
};

export const CustomerPhotosContractFixture = () => <PhotoLinkPage actions={actions} />;
