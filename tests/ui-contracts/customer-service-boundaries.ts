import { buildContactEcho, buildSiteEcho } from '@/lib/clients/relation-echo';
import type {
  UpdateClientInput,
  CreateClientInput,
  SaveClientContactInput,
  SaveClientSiteInput,
} from '@/lib/clients/actions';
import type { CommunicationGuidance, RelationshipActionResult } from '@/lib/customer-relationships/types';
import type { CreateClientResult } from '@/lib/jobs/types';
import { holdWrite, unexpectedWrite } from './held-write-boundary';
import {
  endClientSiteRoleContract,
  updateClientContactContract,
  updateClientSiteContract,
} from './client-relation-boundaries';

declare global {
  interface Window {
    /** The contact links the guard opened. */
    uiContractOpenedLinks?: string[];
    uiContractGuidance?: 'lost' | 'refused' | 'clear' | 'held' | undefined;
    /** Clears the contact check a spec holds with `held`. */
    uiContractClearHeldGuidance?: () => void;
  }
}

/** The existing customer the create contract's refusal `possible_duplicates` names. */
export const CONTRACT_DUPLICATE = {
  clientId: '10000000-0000-4000-8000-000000000021',
  clientName: 'Erika Musterfrau',
} as const;

// The create dialog's save waits at the write gate. The spec accepts it, or
// refuses it with a code; `possible_duplicates` answers with one match.
export async function createClient(
  input: CreateClientInput,
  createDespiteMatches?: boolean,
): Promise<CreateClientResult> {
  const refusal = await holdWrite(
    createDespiteMatches ? 'createClient:despite-matches' : 'createClient',
    input,
  );
  if (refusal === 'possible_duplicates') {
    return {
      success: false,
      error: refusal,
      matches: [{ ...CONTRACT_DUPLICATE, matchedOn: ['phone', 'name'] }],
      moreMatches: false,
    };
  }
  if (refusal !== null) return { success: false, error: refusal };
  return {
    success: true,
    client: {
      id: '10000000-0000-4000-8000-000000000022',
      organizationId: '10000000-0000-4000-8000-000000000001',
      name: input.name,
      clientType: input.clientType,
      customerNumber: null,
      invoiceEmail: null,
      invoiceDelivery: 'email',
      email: input.email ?? null,
      phone: input.phone ?? null,
      address: input.address ?? null,
      notes: input.notes ?? null,
      createdAt: '',
      updatedAt: '',
    },
  };
}

/** The create dialog refreshes the route only inside a select; the contract mounts it on its own. */
export function useRouter(): { refresh: () => void } {
  return { refresh: () => undefined };
}
export async function updateClient(clientId: string, input: UpdateClientInput) {
  const refusal = await holdWrite('updateClient', { clientId, input });
  return { success: false as const, error: refusal ?? 'update_failed' };
}
export async function deleteClient(): Promise<never> {
  throw new Error('Unexpected customer mutation in read contract');
}
export async function archiveClient(clientId: string) {
  const refusal = await holdWrite('archiveClient', { clientId });
  return refusal === null ? { success: true as const } : { success: false as const, error: refusal };
}
export async function restoreClient(): Promise<never> {
  throw new Error('Unexpected customer mutation in read contract');
}

// The customer's contact and work-site rows archive through these two writes.
export const updateClientContact = updateClientContactContract;
export const updateClientSite = updateClientSiteContract;
export async function createClientContact(
  clientId: string,
  input: SaveClientContactInput,
  attemptKey: string,
) {
  const refusal = await holdWrite('create-client-contact', { clientId, input, attemptKey });
  if (refusal && refusal !== 'transport') return { success: false, error: refusal };
  const { contacts } = window.uiContractClientRelations;
  const stored = contacts.find((row) => row.id === attemptKey);
  const contact = stored ?? buildContactEcho({ id: attemptKey, clientId }, input);
  if (!stored) contacts.push(contact);
  if (refusal === 'transport') throw new TypeError('Failed to fetch');
  return { success: true, contact };
}
export async function createClientSite(clientId: string, input: SaveClientSiteInput, attemptKey: string) {
  const refusal = await holdWrite('create-client-site', { clientId, input, attemptKey });
  if (refusal && refusal !== 'transport') return { success: false, error: refusal };
  const { sites } = window.uiContractClientRelations;
  const stored = sites.find((row) => row.id === attemptKey);
  const site = stored ?? buildSiteEcho({ id: attemptKey, clientId }, input);
  if (!stored) sites.push(site);
  if (refusal === 'transport') throw new TypeError('Failed to fetch');
  return { success: true, site };
}

// The communication dialogs' saves and the contact guard's exception wait at the write gate; the
// answer `transport` rejects the call, as a lost connection does.
async function relationshipWrite(kind: string, ...input: unknown[]): Promise<RelationshipActionResult> {
  const refusal = await holdWrite(kind, input);
  if (refusal === 'transport') throw new TypeError('Failed to fetch');
  return refusal === null ? { success: true } : { success: false, error: refusal };
}
export const saveCustomerCommunicationSettings = (...input: unknown[]) =>
  relationshipWrite('save-communication-settings', ...input);
export const saveCustomerCommunicationPreference = (...input: unknown[]) =>
  relationshipWrite('save-communication-preference', ...input);
export const recordCustomerCommunicationException = (...input: unknown[]) =>
  relationshipWrite('record-communication-exception', ...input);
export function loadDocument(url: string): void {
  (window.uiContractOpenedLinks ??= []).push(url);
}

/** The contact guard's check: three warnings, unless a spec has it clear, refused or its answer lost. */
export async function evaluateCustomerCommunicationGuidance(): Promise<
  RelationshipActionResult<CommunicationGuidance>
> {
  if (window.uiContractGuidance === 'lost') throw new TypeError('Failed to fetch');
  if (window.uiContractGuidance === 'refused') return { success: false, error: 'load_failed' };
  if (window.uiContractGuidance === 'held')
    await new Promise<void>((resolve) => (window.uiContractClearHeldGuidance = resolve));
  if (window.uiContractGuidance === 'clear' || window.uiContractGuidance === 'held')
    return { success: true, data: { state: 'allowed', source: 'contact', warnings: [] } };
  return {
    success: true,
    data: {
      state: 'disallowed',
      source: 'contact',
      warnings: ['do_not_contact', 'wrong_contact', 'disallowed_channel'],
    },
  };
}

// The role editor's assignment can be refused while the selected holder stays in the draft.
export async function assignClientSiteRole(input: unknown) {
  const refusal = await holdWrite('assign-client-site-role', input);
  return { success: false as const, error: refusal ?? 'unexpected_error' };
}
export const endClientSiteRole = endClientSiteRoleContract;

/** The writes of the work list's project menu and create form, which no contract reaches. */
const unanswered = (): Promise<never> => new Promise(() => {});
export const updateJob = unanswered;
export const createProject = unanswered;
export const deleteProject = unanswered;

// The customer record shows an existing follow-up without loading older entries; its writes wait at the write gate.
export const getCustomerRelationshipBundle = unexpectedWrite;
export const createCustomerFollowUp = (...input: unknown[]) =>
  relationshipWrite('create-follow-up', ...input);
export const transitionCustomerFollowUp = (...input: unknown[]) =>
  relationshipWrite('transition-follow-up', ...input);
export const updateCustomerFollowUp = (...input: unknown[]) =>
  relationshipWrite('update-follow-up', ...input);
