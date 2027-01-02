import 'server-only';

import { type messageChannel, sendMessage } from '@/lib/delivery/send-message';
import { smsParts } from '@/lib/delivery/sms';
import { logError } from '@/lib/logging';
import type { AdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { internationalDigits } from './link-message';
import { linkPhone } from './list-page-server';

type Channel = z.output<typeof messageChannel>;
export type PhotoSend = { channel: Channel; attemptKey: string; caseId?: string };
type SendInput = PhotoSend & {
  organizationId: string;
  actorId: string;
  linkHash: string;
  message: string;
};

const stateSchema = z.enum(['sending', 'sent', 'delivered', 'failed', 'unknown']);
const reservationSchema = z.object({
  outcome: z.enum([
    ...stateSchema.options,
    'sender_missing',
    'case_limit',
    'budget_exhausted',
    'price_unknown',
  ]),
  delivery_id: uuidSchema.nullable(),
  sender: z.string().min(1).nullable(),
});
export type PhotoDelivery = {
  state: z.output<typeof reservationSchema>['outcome'] | 'invalid_number' | 'unavailable';
  id?: string;
};

// Bundesnetzagentur, mobile number block lengths, excluding paging ranges.
const germanMobile = /^49(?:15\d{9}|160[0-8]\d{6}|1609\d{7}|16[23]\d{7}|17[0-57-9]\d{7}|176\d{8})$/;

function destination(phone: string | null, channel: Channel): string | null {
  if (!phone || !/^\+?[\d ()./-]+$/.test(phone)) return null;
  const digits = internationalDigits(phone);
  if (!digits || !/^[1-9]\d{6,14}$/.test(digits)) return null;
  if (channel === 'sms' && !germanMobile.test(digits)) return null;
  return '+' + digits;
}

async function handOff(
  admin: AdminClient,
  input: SendInput,
  deliveryId: string,
  from: string,
  to: string,
): Promise<PhotoDelivery> {
  try {
    const result = sendMessage({ deliveryId, from, to, text: input.message, channel: input.channel });
    const accepted = result.status === 'accepted';
    const { data, error } = await admin.rpc(
      'record_message_result',
      rpcArgs('record_message_result', {
        p_organization_id: input.organizationId,
        p_delivery_id: deliveryId,
        p_outcome: accepted ? result.outcome : result.status,
        p_provider_id: accepted ? result.messageId : null,
        p_failure_code: accepted ? (result.outcome === 'failed' ? 'delivery_failed' : null) : result.code,
      }),
    );
    if (error) throw error;
    return { id: deliveryId, state: stateSchema.parse(data) };
  } catch {
    // The reservation remains charged. Only its original worker may send.
    logError('sendPhotoLink: outcome uncertain', 'message_unknown');
    return { id: deliveryId, state: 'unknown' };
  }
}

/** The link already exists. Every refusal leaves it available for manual sharing. */
export async function sendPhotoLink(admin: AdminClient, input: SendInput): Promise<PhotoDelivery> {
  try {
    const query = admin
      .from('photo_cases')
      .select('id,customer_phone,client_requests(caller_phone)')
      .eq('organization_id', input.organizationId);
    const customer = await (
      input.caseId ? query.eq('id', input.caseId) : query.eq('attempt_key', input.attemptKey)
    ).single();
    if (customer.error) throw customer.error;
    const to = destination(linkPhone(customer.data), input.channel);
    if (!to) {
      // The office may have cleared the request's phone since the first press.
      const { data, error } = await admin
        .from('message_deliveries')
        .select('id,state')
        .eq('organization_id', input.organizationId)
        .eq('case_id', customer.data.id)
        .eq('attempt_key', input.attemptKey)
        .eq('channel', input.channel)
        .maybeSingle();
      if (error) throw error;
      return data ? { id: data.id, state: stateSchema.parse(data.state) } : { state: 'invalid_number' };
    }
    const { data, error } = await admin
      .rpc('reserve_message_delivery', {
        p_organization_id: input.organizationId,
        p_actor_id: input.actorId,
        p_link_hash: input.linkHash,
        p_case_id: customer.data.id,
        p_attempt_key: input.attemptKey,
        p_channel: input.channel,
        p_parts: input.channel === 'sms' ? smsParts(input.message) : 1,
      })
      .single();
    if (error) throw error;
    const { delivery_id: id, outcome, sender } = reservationSchema.parse(data);
    if (id && sender && outcome === 'sending') return handOff(admin, input, id, sender, to);
    return { state: outcome, ...(id ? { id } : {}) };
  } catch {
    logError('sendPhotoLink: reservation unavailable', 'message_unavailable');
    return { state: 'unavailable' };
  }
}
