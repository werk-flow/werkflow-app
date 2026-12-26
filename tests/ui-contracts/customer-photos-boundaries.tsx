import { PhotoLinkPage } from '@/components/fotos/photo-link-page';
import type { CustomerActions } from '@/lib/photo-cases/customer-client';
import { holdWrite } from './held-write-boundary';

const BUSINESS = { name: 'Musterbetrieb Haustechnik GmbH', phone: '0221 5550100' };

/** The three calls of the page, each held until the spec answers it; `sent` answers for a case that had already arrived. */
const actions: CustomerActions = {
  open: async (token) => {
    const error = await holdWrite('open', { token });
    if (error === 'photo_link_invalid') return { success: true, link: { state: 'invalid' } };
    if (error === 'sent') return { success: true, link: { state: 'received', business: BUSINESS } };
    return error
      ? { success: false, error }
      : { success: true, link: { state: 'ready', business: BUSINESS } };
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
};

export const CustomerPhotosContractFixture = () => <PhotoLinkPage actions={actions} />;
