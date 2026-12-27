import { Activity, useEffect, useState, type MouseEvent } from 'react';

import PhotoPrivacyPage from '@/app/fotos/datenschutz/page';
import { PhotoLinkPage } from '@/components/fotos/photo-link-page';
import type { CustomerActions } from '@/lib/photo-cases/customer-client';
import type { PhotoVerdict } from '@/lib/photo-cases/photo-check';
import { holdWrite } from './held-write-boundary';

/** The office's words, which no page turns into a link or a tag. */
const WANTED = 'Ein Foto vom <b>Typenschild</b>:\nhttps://boese.example.test/klick';
const BUSINESS = {
  name: 'Musterbetrieb Haustechnik GmbH',
  address: ['Musterweg 1', '12345 Musterstadt'],
  phone: '0221 5550100',
};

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
    if (error === 'withdrawn') return { success: true, link: { state: 'withdrawn', business: BUSINESS } };
    // What the office asked for later; `asked_photo` for a customer who had already added a photo.
    if (error === 'asked' || error === 'asked_photo')
      return {
        success: true,
        link: {
          state: 'asked',
          business: BUSINESS,
          request: { id: 'request', text: WANTED },
          photos: error === 'asked' ? [] : [{ id: 'kept', topic: 'nachgereicht', slot: 'zwei' }],
        },
      };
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
  answer: async (token, answer) => {
    const error = await holdWrite('answer', { token, ...answer });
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

const PRIVACY = '/fotos/datenschutz';

/**
 * Both pages as the router shows them: it keeps the page that was left, hidden, and shows it again on the way back, but
 * only for a history entry it wrote itself (`handlePopState` in Next's `app-router`). The privacy page asks the server
 * itself, so a spec answers its request.
 */
function CustomerVisit() {
  const [isPrivacyShown, setIsPrivacyShown] = useState(false);
  const [wasPrivacyShown, setWasPrivacyShown] = useState(false);
  useEffect(() => {
    const replaceState = window.history.replaceState.bind(window.history);
    window.history.replaceState = (_data, unused, url) => replaceState({ __NA: true }, unused, url);
    window.history.replaceState(null, '');
    const show = (event: PopStateEvent) => {
      if (event.state?.__NA) setIsPrivacyShown(window.location.pathname === PRIVACY);
    };
    window.addEventListener('popstate', show);
    return () => {
      window.history.replaceState = replaceState;
      window.removeEventListener('popstate', show);
    };
  }, []);
  const follow = (event: MouseEvent) => {
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (link?.pathname !== PRIVACY) return;
    event.preventDefault();
    window.history.pushState({ __NA: true }, '', link.href);
    setIsPrivacyShown(true);
    setWasPrivacyShown(true);
  };
  return (
    <div onClickCapture={follow}>
      <Activity mode={isPrivacyShown ? 'hidden' : 'visible'}>
        <PhotoLinkPage actions={actions} />
      </Activity>
      {wasPrivacyShown && (
        <Activity mode={isPrivacyShown ? 'visible' : 'hidden'}>
          <PhotoPrivacyPage />
        </Activity>
      )}
    </div>
  );
}

/**
 * `contract-photo-visit` ends the visit with `false` and starts one from nothing with `true`: no module of the pages
 * keeps anything, so a spec with several visits loads the bundle, most of a test's time, only once.
 */
export function CustomerPhotosContractFixture() {
  const [isVisiting, setIsVisiting] = useState(true);
  useEffect(() => {
    const turn = (event: Event) => {
      if (event instanceof CustomEvent) setIsVisiting(event.detail === true);
    };
    window.addEventListener('contract-photo-visit', turn);
    return () => window.removeEventListener('contract-photo-visit', turn);
  }, []);
  return isVisiting && <CustomerVisit />;
}
