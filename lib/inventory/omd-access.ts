import 'server-only';

import { createHash, randomBytes } from 'node:crypto';

import type { ActionResult } from '@/lib/action-result';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import type { KnownWholesaler } from '@/lib/wholesaler-access/known-wholesalers';
import { openWholesalerLogin } from '@/lib/wholesaler-access/connection-open';
import { z } from '@/lib/zod';
import { fetchOmdArticle, type OmdLogin, type OmdWholesaler } from './omd/client';
import { OMD_FAILURE_REASONS } from './omd-schemas';
import type { StagedImportLine } from './wholesaler-import-schemas';

// The OMD access the price fetch's Server Actions (lib/inventory/omd-actions.ts)
// and a basket's lookup (lib/inventory/omd-basket-lookup.ts) share
// (werk-flow/werkflow-planning#770, #961). Only the server opens the
// organization's stored login (lib/wholesaler-access/connection-open.ts), for
// one request, and calls only the known wholesaler addresses. Each answer
// becomes a line of a draft wholesaler batch with source 'omd'; the existing
// preview and confirm (lib/inventory/wholesaler-import-actions.ts) write the
// catalog row and the dated price in one database call. Every caller resolves
// the manager context first.
//
// Tracing: an OMD request URL carries the customer number and the article
// number. No instrumentation in use records an outbound URL;
// lib/inventory/omd/transport-tracing.test.ts fails when one is added.

const refusal = writeRefusalFor(new Set(['not_authorized', 'supplier_not_found', 'import_not_found']));

const omdClientsSchema = z.record(z.string(), z.string().min(1).max(500));

/** The client id the wholesaler gave WerkFlow (server secret OMD_CLIENTS), or null. */
function omdClientId(wholesalerKey: string): string | null {
  const raw = process.env.OMD_CLIENTS;
  if (!raw) return null;
  try {
    const parsed = omdClientsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? (parsed.data[wholesalerKey] ?? null) : null;
  } catch {
    return null;
  }
}

/**
 * The OMD addresses of a known wholesaler. Under `bun test` only, a made-up
 * wholesaler reaches the local stand-in (lib/testing/omd-stand-in.ts) instead
 * of its reserved `.example` address.
 */
function omdWholesaler(wholesaler: KnownWholesaler): OmdWholesaler {
  const standIn =
    process.env.NODE_ENV === 'test' && wholesaler.testOnly ? process.env.OMD_STAND_IN_URL : undefined;
  if (!standIn || !wholesaler.omd) return { key: wholesaler.key, omd: wholesaler.omd };
  return {
    key: wholesaler.key,
    omd: { ...wholesaler.omd, tokenUrl: `${standIn}/token`, productUrl: `${standIn}/product` },
  };
}

type OpenedOmd = { wholesaler: OmdWholesaler; login: OmdLogin; supplierName: string };

/** The decrypted OMD access of a supplier's connection, for this request only. */
export async function openOmdAccess(
  context: ActionContext,
  supplierId: string,
): Promise<ActionResult<{ access: OpenedOmd }>> {
  const { data, error } = await createSupabaseAdminClient()
    .from('inventory_supplier_connections')
    .select('wholesaler_key')
    .eq('organization_id', context.orgId)
    .eq('supplier_id', supplierId)
    .maybeSingle();
  if (error) {
    logError('openOmdAccess: connection read failed', error);
    return { success: false, error: 'load_failed' };
  }
  if (!data) return { success: false, error: 'not_connected' };
  const opened = await openWholesalerLogin(context, data.wholesaler_key, 'price-service');
  if (!opened.success) {
    // A key or secret that does not open is the operator's problem; the office sees "not set up".
    return opened.error === 'not_authorized' || opened.error === 'load_failed'
      ? { success: false, error: opened.error }
      : { success: false, error: 'not_connected' };
  }
  const { login } = opened;
  // The connection may have moved to another supplier since the read above.
  if (login.supplierId !== supplierId) return { success: false, error: 'not_connected' };
  const clientId = omdClientId(login.wholesaler.key);
  if (!login.wholesaler.omd || !clientId) return { success: false, error: 'connection_unavailable' };
  // A wholesaler with OMD always needs a password (wholesalerNeedsPassword); a row without one is not set up.
  if (login.password === null) return { success: false, error: 'not_connected' };
  return {
    success: true,
    access: {
      wholesaler: omdWholesaler(login.wholesaler),
      supplierName: login.wholesaler.name,
      login: {
        userName: login.userName,
        password: login.password,
        customerNumber: login.customerNumber,
        clientId,
        clientSecret: login.clientSecret,
      },
    },
  };
}

export type ArticleAnswer = Awaited<ReturnType<typeof fetchOmdArticle>>;

export async function fetchArticle(access: OpenedOmd, articleNumber: string): Promise<ArticleAnswer> {
  return fetchOmdArticle({
    wholesalerKey: access.wholesaler.key,
    knownWholesalers: [access.wholesaler],
    login: access.login,
    articleNumber,
    transport: fetch,
  });
}

/** A fetched answer as the staged line a DATANORM delivery would give, or the refusal's line. */
export function stagedLine(articleNumber: string, answer: ArticleAnswer, ordinal: number): StagedImportLine {
  const position = { ordinal, file_name: 'OMD', line_number: ordinal + 1 };
  if (answer.success) {
    // The catalog keeps a missing name addition as an empty one, as a delivery does.
    return { ...answer.line, ...position, name_addition: answer.line.name_addition ?? '' };
  }
  return {
    ...position,
    kind: 'rejection',
    article_number: articleNumber,
    name: null,
    name_addition: null,
    unit_text: null,
    price_quantity: null,
    price_kind: null,
    price_cents: null,
    rebate_group: null,
    main_product_group: null,
    product_group: null,
    ean: null,
    matchcode: null,
    reason_code: answer.error,
    reason: OMD_FAILURE_REASONS[answer.error],
  };
}

/**
 * Opens a draft OMD batch for a supplier with its first lines, in one call; its
 * random hash never matches a delivery's, so no repeat warning.
 */
export async function openOmdBatch(
  context: ActionContext,
  supplierId: string,
  supplierName: string,
  lines: StagedImportLine[] | null,
): Promise<ActionResult<{ importId: string }>> {
  const { data, error } = await createSupabaseAdminClient().rpc(
    'open_supplier_catalog_batch',
    rpcArgs('open_supplier_catalog_batch', {
      p_organization_id: context.orgId,
      p_actor_id: context.userId,
      p_supplier_id: supplierId,
      p_file_names: ['OMD'],
      p_content_hash: createHash('sha256').update(randomBytes(32)).digest('hex'),
      // The fetch day is the catalog row's date and the price's first day.
      p_header: {
        format_version: 'OMD',
        supplier_text: supplierName,
        date: getBusinessTodayIso(),
        currency: 'EUR',
      },
      p_rebate_groups: [],
      p_skipped: [],
      p_source: 'omd',
      p_lines: lines,
    }),
  );
  if (error) return refusal(error, 'save_failed', 'openOmdBatch: open failed');
  const importId = uuidSchema.safeParse(data);
  if (!importId.success) {
    logError('openOmdBatch: unexpected batch id');
    return { success: false, error: 'save_failed' };
  }
  return { success: true, importId: importId.data };
}

export async function stageLines(
  context: ActionContext,
  importId: string,
  lines: StagedImportLine[],
): Promise<ActionResult> {
  if (lines.length === 0) return { success: true };
  const { error } = await createSupabaseAdminClient().rpc(
    'stage_supplier_catalog_import_lines',
    rpcArgs('stage_supplier_catalog_import_lines', {
      p_organization_id: context.orgId,
      p_actor_id: context.userId,
      p_import_id: importId,
      p_lines: lines,
    }),
  );
  return error ? refusal(error, 'save_failed', 'omd: staging failed') : { success: true };
}
