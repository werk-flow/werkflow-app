import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// The boundary of the stored wholesaler logins: what the settings form sends,
// what the page shows, and the German sentence of each refusal. A secret
// travels only from the form to the save action; no type here carries one
// back to a client.

const wholesalerKeySchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/);
const userNameSchema = z.string().trim().min(1).max(200);
const customerNumberSchema = z
  .string()
  .trim()
  .max(100)
  .transform((value) => (value === '' ? null : value));
const secretSchema = z.string().min(1).max(500);

export const saveWholesalerConnectionInputSchema = z.object({
  organizationId: uuidSchema,
  wholesalerKey: wholesalerKeySchema,
  /** The supplier a new connection belongs to: an existing one, or a new one named like the wholesaler. */
  supplier: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('existing'), supplierId: uuidSchema }),
    z.object({ kind: z.literal('new') }),
  ]),
  /** The stored login the form showed, null for none: a save from a stale form is refused. */
  expectedConnectionId: uuidSchema.nullable(),
  /** The revision of that login the form showed, null for none. */
  expectedRevision: z.string().max(64).nullable(),
  userName: userNameSchema,
  customerNumber: customerNumberSchema,
  /** Null keeps the stored password; a connection to a wholesaler that needs one must hold one. */
  password: secretSchema.nullable(),
  clientSecret: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('keep') }),
    z.object({ kind: z.literal('set'), value: secretSchema }),
    z.object({ kind: z.literal('remove') }),
  ]),
});
export type SaveWholesalerConnectionInput = z.input<typeof saveWholesalerConnectionInputSchema>;

export const removeWholesalerConnectionInputSchema = z.object({
  organizationId: uuidSchema,
  wholesalerKey: wholesalerKeySchema,
  /** The stored login and its revision the confirmation named: no other one, or a newer save of it, is removed. */
  connectionId: uuidSchema,
  revision: z.string().max(64),
});

/** When and by whom a write-only secret was stored; never the value. */
export type StoredSecret = { setAt: string; setByName: string };

/** One offered wholesaler as the Admin's settings show it. */
export type WholesalerConnectionView = {
  key: string;
  name: string;
  /** Whether the connection keeps a password; without, the shop asks on its own login page. */
  passwordNeeded: boolean;
  connection: {
    /** The row's id, so a save or removal acts only on the login the form showed. */
    id: string;
    /** Changes with every save, so an open form takes over another session's edit. */
    revision: string;
    supplierName: string;
    userName: string;
    customerNumber: string | null;
    /** Null when none is stored, as for a wholesaler that needs none. */
    password: StoredSecret | null;
    clientSecret: StoredSecret | null;
  } | null;
};

export type SupplierOption = { id: string; name: string };

/** One offered wholesaler as Büro sees it: only whether a login is stored. */
export type WholesalerAccessFlag = { key: string; name: string; connected: boolean };
