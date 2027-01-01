import type { OfferCatalogLine } from '@/lib/invoices/line-sources';
import { holdWrite } from './held-write-boundary';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

// The offer actions and router in the contract fixture: every create the
// dialog sends is counted, so a contract can prove a press sent none; a
// header save waits until the spec answers it, and `answer_lost` throws as a
// save whose answer never arrived.
declare global {
  interface Window {
    uiContractOfferCreates: number;
    uiContractContentStore?: { version: number; attempts: Record<string, number> };
    uiContractFailPickReads: boolean;
    uiContractPickReads: Record<
      'article' | 'leistung' | 'package',
      {
        hold: boolean;
        release: (() => void) | null;
      }
    >;
    /** While true, the article picker's price read waits until the spec calls `uiContractArticleRead`. */
    uiContractHoldArticleRead: boolean;
    uiContractArticleRead: (() => void) | null;
    /** While true, the article has no sale price today and the read refuses it. */
    uiContractArticleUnpriced: boolean;
    /** The names of the files „Annahme erfassen“ staged, in order. */
    uiContractStagedUploads: string[];
    uiContractOfferOrganization?: string;
  }
}

window.uiContractOfferCreates = 0;
window.uiContractFailPickReads = false;
window.uiContractPickReads = {
  article: { hold: false, release: null },
  leistung: { hold: false, release: null },
  package: { hold: false, release: null },
};

async function waitForPick(kind: keyof Window['uiContractPickReads']) {
  const gate = window.uiContractPickReads[kind];
  if (gate.hold)
    await new Promise<void>((resolve) => {
      gate.release = resolve;
    });
}
window.uiContractHoldArticleRead = false;
window.uiContractArticleRead = null;
window.uiContractArticleUnpriced = false;
window.uiContractStagedUploads = [];

export async function createOffer(): Promise<{ success: false; error: string }> {
  window.uiContractOfferCreates += 1;
  return { success: false, error: 'save_failed' };
}

export async function updateOffer(
  input: unknown,
): Promise<
  { success: true; offerId: string; version: number; updatedAt: string } | { success: false; error: string }
> {
  const refusal = await holdWrite('update-offer', input);
  if (refusal === 'answer_lost') throw new Error('The answer of the save was lost.');
  return refusal
    ? { success: false, error: refusal }
    : { success: true, offerId: 'contract-offer', version: 2, updatedAt: '2026-11-23T08:00:00.000000+00:00' };
}

// The content version each attempt key was saved as: a repeat answers the first save's.
const contentVersions = new Map<string, number>();

function attemptKeyOf(input: unknown): string {
  return typeof input === 'object' &&
    input !== null &&
    'attemptKey' in input &&
    typeof input.attemptKey === 'string'
    ? input.attemptKey
    : '';
}

/**
 * A content save the spec answers. An accepted save takes the next version, the
 * first 2; `answer_lost` saves and throws, as a save whose answer never
 * arrived; a repeat under the same attempt key answers its first version, as
 * the database replays it.
 */
export async function saveOfferContent(
  input: unknown,
): Promise<
  | { success: true; offerId: string; contentVersion: number; updatedAt: string }
  | { success: false; error: string }
> {
  const refusal = await holdWrite('save-offer-content', input);
  if (refusal && refusal !== 'answer_lost') return { success: false, error: refusal };
  const key = attemptKeyOf(input);
  const expectedVersion =
    typeof input === 'object' &&
    input !== null &&
    'expectedContentVersion' in input &&
    typeof input.expectedContentVersion === 'number'
      ? input.expectedContentVersion
      : 1;
  const store = window.uiContractContentStore;
  const replay = store?.attempts[key] ?? contentVersions.get(key);
  if (replay === undefined && store && store.version !== expectedVersion)
    return { success: false, error: 'offer_changed' };
  const contentVersion = replay ?? expectedVersion + 1;
  if (store) {
    store.attempts[key] = contentVersion;
    store.version = Math.max(store.version, contentVersion);
  }
  contentVersions.set(key, contentVersion);
  if (refusal === 'answer_lost') throw new Error('The answer of the save was lost.');
  return {
    success: true,
    offerId: 'contract-offer',
    contentVersion,
    updatedAt: '2026-11-26T08:00:00.000000+00:00',
  };
}

/**
 * The article picker's price read: one Position from an article whose stored
 * unit is outside the list, so a contract can show the unit question.
 */
export async function readOfferArticleLine(): Promise<
  { success: true; line: OfferCatalogLine } | { success: false; error: 'source_unpriced' | 'read_failed' }
> {
  await waitForPick('article');
  if (window.uiContractHoldArticleRead) {
    await new Promise<void>((resolve) => {
      window.uiContractArticleRead = resolve;
    });
  }
  if (window.uiContractFailPickReads) return { success: false, error: 'read_failed' };
  if (window.uiContractArticleUnpriced) return { success: false, error: 'source_unpriced' };
  return {
    success: true,
    line: {
      name: 'Kupferbogen 15 mm',
      description: '',
      unit: null,
      unitPriceCents: 495,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      source: {
        kind: 'article',
        id: 'contract-article',
        number: 'KB-15',
        name: 'Kupferbogen 15 mm',
        archived: false,
      },
      cost: { amountCents: 310, priceQuantity: 1 },
      priceSource: { kind: 'listenpreis', proof: 'contract-proof' },
    },
  };
}

/** „Bearbeiten“ of the sent offer: the start of revision 2 the spec answers. */
export async function startOfferRevision(
  input: unknown,
): Promise<
  | { success: true; offerId: string; revision: number; version: number; updatedAt: string }
  | { success: false; error: string }
> {
  const refusal = await holdWrite('start-offer-revision', input);
  return refusal
    ? { success: false, error: refusal }
    : {
        success: true,
        offerId: 'contract-offer',
        revision: 2,
        version: 2,
        updatedAt: '2026-11-27T08:00:00.000000+00:00',
      };
}

/**
 * The signed copy „Annahme erfassen“ stages before it records: each upload is
 * counted and stored under the next document id, the first ending in 1.
 */
export async function stageDocumentUpload(
  file: File,
  expectedOrganizationId: string,
): ReturnType<typeof import('@/lib/documents/upload-client').stageDocumentUpload> {
  if (expectedOrganizationId !== (window.uiContractOfferOrganization ?? 'contract-organization'))
    return { success: false, error: 'organization_changed' };
  window.uiContractStagedUploads.push(file.name);
  return {
    success: true,
    documentId: `97000000-0000-4000-8000-${String(window.uiContractStagedUploads.length).padStart(12, '0')}`,
  };
}

/** „Annahme erfassen“ of the sent offer: the Annahme the spec answers; `answer_lost` throws as a lost answer. */
export async function acceptOffer(
  input: unknown,
): Promise<
  { success: true; offerId: string; version: number; updatedAt: string } | { success: false; error: string }
> {
  const refusal = await holdWrite('accept-offer', input);
  if (refusal === 'answer_lost') throw new Error('The answer of the Annahme was lost.');
  return refusal
    ? { success: false, error: refusal }
    : { success: true, offerId: 'contract-offer', version: 2, updatedAt: '2026-11-28T08:00:00.000000+00:00' };
}

/** „In Arbeit übernehmen“: a new job, with one article Position planned as no material. */
export async function convertOfferToWork(input: unknown): Promise<
  | {
      success: true;
      offerId: string;
      version: number;
      updatedAt: string;
      kind: 'job';
      workId: string;
      unplannedPositions: string[];
    }
  | { success: false; error: string }
> {
  const refusal = await holdWrite('convert-offer', input);
  return refusal
    ? { success: false, error: refusal }
    : {
        success: true,
        offerId: 'contract-offer',
        version: 2,
        updatedAt: '2026-11-28T09:00:00.000000+00:00',
        kind: 'job',
        workId: 'contract-job',
        unplannedPositions: ['1.3'],
      };
}

async function answerDecision(kind: string, input: unknown) {
  const refusal = await holdWrite(kind, input);
  if (refusal === 'answer_lost') throw new Error('The answer of the decision was lost.');
  return refusal ? { success: false, error: refusal } : { success: true };
}

export const closeOffer = (input: unknown) => answerDecision('close-offer', input);
export const withdrawOfferAcceptance = (input: unknown) => answerDecision('withdraw-acceptance', input);

/** „Als gesendet festhalten“ of the draft: revision 1, sent as the spec answers; `answer_lost` throws. */
export async function sendOffer(
  input: unknown,
): Promise<
  { success: true; offerId: string; revision: number; documentId: string } | { success: false; error: string }
> {
  const refusal = await holdWrite('send-offer', input);
  if (refusal === 'answer_lost') throw new Error('The answer of the send was lost.');
  return refusal
    ? { success: false, error: refusal }
    : { success: true, offerId: 'contract-offer', revision: 1, documentId: 'contract-document' };
}

/** The Leistung picker's price read: one hour at the customer's own price, with its cost rate. */
export async function readOfferLeistungLine(): Promise<
  { success: true; line: OfferCatalogLine } | { success: false; error: 'read_failed' }
> {
  await waitForPick('leistung');
  if (window.uiContractFailPickReads) return { success: false, error: 'read_failed' };
  return {
    success: true,
    line: {
      name: 'Monteurstunde',
      description: '',
      unit: 'hour',
      unitPriceCents: 7250,
      priceQuantity: 1,
      taxRateBasisPoints: 1900,
      source: {
        kind: 'leistung',
        id: 'contract-leistung',
        number: 'L-7',
        name: 'Monteurstunde',
        archived: false,
      },
      cost: { amountCents: 4180, priceQuantity: 1 },
      // The customer's own hourly rate, version 2.
      priceSource: {
        kind: 'kundenkondition',
        condition: { id: 'contract-condition', version: 2, validFrom: '2026-01-01' },
        proof: 'contract-proof',
      },
    },
  };
}

export const useRealtimeRouterRefresh = (): void => undefined;

export function useRouter(): { push: () => void; refresh: () => void } {
  return {
    push: () => undefined,
    refresh: () => void window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT)),
  };
}

/** Two priced lines arrive together, after the contract releases the Paket read. */
export async function readOfferPackage(): Promise<
  | ({
      success: true;
    } & import('@/lib/price-catalog/packages').PackageInsert)
  | { success: false; error: 'read_failed' }
> {
  await waitForPick('package');
  if (window.uiContractFailPickReads) return { success: false, error: 'read_failed' };
  return {
    success: true,
    source: {
      packageId: 'contract-package',
      versionId: 'contract-package-version',
      version: 1,
      name: 'Wartungspaket',
    },
    lines: ['Dichtungssatz', 'Brenner reinigen'].map((name) => ({
      kind: 'free',
      name,
      description: '',
      quantity: '1',
      unit: 'piece',
      unitPriceCents: 2500,
      taxRateBasisPoints: 1900,
    })),
    skipped: [],
  };
}
export async function savePackage(input: import('@/lib/price-catalog/action-schemas').SavePackageInput) {
  const refusal = await holdWrite('save-package', input);
  return refusal ? { success: false, error: refusal } : { success: true, version: input.expectedVersion + 1 };
}
export async function setPackageArchived(input: unknown) {
  const refusal = await holdWrite('archive-package', input);
  return refusal ? { success: false, error: refusal } : { success: true };
}

/** A Textbaustein save waits until the spec answers it; a new one answers the fixture's id. */
export async function saveTextBlock(input: import('@/lib/price-catalog/action-schemas').SaveTextBlockInput) {
  const refusal = await holdWrite('save-text-block', input);
  return refusal
    ? { success: false, error: refusal }
    : {
        success: true,
        textBlockId: input.textBlockId ?? '38880000-0000-4000-8000-000000000102',
        version: input.expectedVersion + 1,
        updatedAt: '2026-12-04T08:00:00.123456+00:00',
      };
}
export async function setTextBlockArchived(input: unknown) {
  const refusal = await holdWrite('archive-text-block', input);
  return refusal ? { success: false, error: refusal } : { success: true };
}
