import type { LaunchField } from '@/lib/ids/launch-page';
import { uuidSchema } from '@/lib/validation/uuid';
import type { WholesalerLogin } from '@/lib/wholesaler-access/connection-open';
import type { KnownWholesaler } from '@/lib/wholesaler-access/known-wholesalers';
import { z } from '@/lib/zod';

// The parts of opening a wholesaler's shop through IDS Connect that hold no
// request state (werk-flow/werkflow-planning#904, design section 2 on #736):
// what the opening form sends, the return address and the login fields the
// shop receives. app/api/ids/shop/route.ts runs the steps in order.

/** The opening form's three fields: wholesaler, and the job, project or Lager the basket is for. */
export const shopOpeningSchema = z.object({
  wholesalerKey: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
  targetKind: z.enum(['job', 'project', 'location']),
  targetId: uuidSchema,
});
export type ShopOpening = z.infer<typeof shopOpeningSchema>;

/** IDS 2.5 takes at most this many characters per login field and 256 for the return address. */
const LOGIN_FIELD_LIMIT = 50;
const HOOK_URL_LIMIT = 256;

/**
 * The shop address the form posts to. Under `bun test` only, a made-up
 * wholesaler's shop is the local stand-in (lib/testing/ids-stand-in.ts), as
 * for Open Masterdata.
 */
export function shopAddress(wholesaler: KnownWholesaler): string {
  const standIn =
    process.env.NODE_ENV === 'test' && wholesaler.testOnly ? process.env.IDS_STAND_IN_URL : undefined;
  return standIn ?? wholesaler.ids.shopUrl;
}

/**
 * The opening's return address on this deployment's own origin,
 * NEXT_PUBLIC_SITE_URL, never one a request names; null without a usable site
 * address or over the length IDS allows.
 */
export function hookUrl(siteUrl: string | undefined, token: string): string | null {
  if (!siteUrl) return null;
  let origin: string;
  try {
    const url = new URL(siteUrl);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    origin = url.origin;
  } catch {
    return null;
  }
  const address = `${origin}/api/ids/warenkorb/${token}`;
  return address.length <= HOOK_URL_LIMIT ? address : null;
}

/** The values of a login the wholesaler's shop is sent, by IDS field; null for one it is not sent. */
function idsLoginValues(
  wholesaler: KnownWholesaler,
  login: Pick<WholesalerLogin, 'userName' | 'customerNumber' | 'password'>,
): Array<{ name: KnownWholesaler['ids']['loginFields'][number]; value: string | null }> {
  const values = {
    kndnr: login.customerNumber,
    name_kunde: login.userName,
    pw_kunde: wholesaler.ids.postPassword ? login.password : null,
  };
  return wholesaler.ids.loginFields.map((name) => ({ name, value: values[name] }));
}

/**
 * Whether a value the wholesaler's shop is sent is longer than IDS allows, so
 * saving refuses the login the shop could never take (an absent password is
 * the stored one, checked when it was saved).
 */
export function idsLoginTooLong(
  wholesaler: KnownWholesaler,
  login: Pick<WholesalerLogin, 'userName' | 'customerNumber' | 'password'>,
): boolean {
  return idsLoginValues(wholesaler, login).some(
    ({ value }) => value !== null && value.length > LOGIN_FIELD_LIMIT,
  );
}

/**
 * The opening form's fields: the basket return action, the version, the
 * return address and only the login fields the wholesaler's shop asks for. The
 * password goes along only when the entry fills it in. A field over the length
 * IDS allows refuses rather than sending a cut login.
 */
export function launchFields(
  login: WholesalerLogin,
  returnAddress: string,
): { ok: true; fields: LaunchField[] } | { ok: false; reason: 'login_too_long' | 'password_missing' } {
  const fields: LaunchField[] = [
    { name: 'action', value: 'WKE' },
    { name: 'version', value: '2.5' },
    { name: 'hookurl', value: returnAddress },
  ];
  for (const { name, value } of idsLoginValues(login.wholesaler, login)) {
    if (name === 'pw_kunde' && login.wholesaler.ids.postPassword && value === null)
      return { ok: false, reason: 'password_missing' };
    if (value === null) continue;
    if (value.length > LOGIN_FIELD_LIMIT) return { ok: false, reason: 'login_too_long' };
    fields.push({ name, value });
  }
  return { ok: true, fields };
}
