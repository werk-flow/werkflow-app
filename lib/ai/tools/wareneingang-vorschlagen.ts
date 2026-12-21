import 'server-only';

import { randomUUID } from 'node:crypto';

import { revalidatePath } from 'next/cache';

import { readPdfTextRows } from '@/lib/ai/files/pdf-text';
import { proposedLine } from '@/lib/ai/receipt-lines';
import { AI_EXTRACT_LIMITS, AI_UPLOAD_LIMITS } from '@/lib/ai/limits';
import { AI_RECEIPT_UNITS } from '@/lib/ai/thread-types';
import {
  type AiApprovalProposal,
  type AiApprovalStage,
  type AiToolRun,
  defineTool,
} from '@/lib/ai/tools/define-tool';
import { buildDocumentStoragePath } from '@/lib/documents/storage-path';
import { logError } from '@/lib/logging';
import { MAX_POSITION, readThreadFile } from '@/lib/ai/tools/lieferschein-lesen';
import { readPurchaseOrderFor, readReceivableOrdersByArticle } from '@/lib/inventory/order-reads';
import { canReceivePurchaseOrder } from '@/lib/inventory/order-schemas';
import type { ActionContext } from '@/lib/org/action-context';
import { copyStorageObject, discardStorageObjects, readStorageObject } from '@/lib/storage/r2';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';

// „Wareneingang vorschlagen“ (werk-flow/werkflow-planning#544, KI-18): after „Lieferschein
// lesen“, proposes E1's goods receipt for the open order that carries the Lieferschein's
// article numbers, into its Lager or straight onto its Auftrag. Nothing books until the person
// confirms the card; they correct quantity and unit per line on it. The approval binds the
// order lines this tool resolved and the file, never an id of the model, and every quantity is
// compared with the PDF's own text (decision 48 of #20): a falsified one shows as a difference.
// decide_ai_card books it once through app_private.book_goods_receipt_from_ai_approval.

const quantity = z.number().finite().positive().max(999999999.999).multipleOf(0.001);

const input = z.strictObject({
  datei: z.number().int().min(1).max(MAX_POSITION),
  lieferscheinnummer: z.string().trim().max(100).optional(),
  positionen: z
    .array(
      z.strictObject({
        artikelnummer: z.string().trim().min(1).max(40),
        menge: z.number().positive().max(1_000_000),
        einheit: z.string().trim().min(1).max(40),
        packungsinhalt: z.number().positive().max(100_000).optional(),
      }),
    )
    .min(1)
    .max(AI_EXTRACT_LIMITS.maxLines),
});

const boundLine = z.strictObject({
  bestellpositionId: uuidSchema,
  menge: quantity,
  einheit: z.enum(AI_RECEIPT_UNITS),
});
const correction = z.array(boundLine).min(1).max(AI_EXTRACT_LIMITS.maxLines);
/** What the approval binds: the file, the order, its lines as booked, and what they had received when shown. */
const bound = z.strictObject({
  dateiId: uuidSchema,
  bestellungId: uuidSchema,
  lieferscheinnummer: z.string().max(100).nullable(),
  positionen: correction,
  erhalten: z
    .array(
      z.strictObject({
        bestellpositionId: uuidSchema,
        menge: z.number().finite().nonnegative().max(999999999.999),
      }),
    )
    .min(1)
    .max(AI_EXTRACT_LIMITS.maxLines),
});

/** The fixed sentences the model passes on; never text from the file. */
const MESSAGES = {
  twice: 'Gib jede Artikelnummer nur einmal an und fasse doppelte Positionen zusammen.',
  number: 'Eine Artikelnummer mit Anführungszeichen oder Backslash kann ich nicht nachschlagen.',
  waiting: 'Ein Wareneingang wartet schon auf die Bestätigung der Person. Schlag keinen weiteren vor.',
  noFile: 'In diesem Gespräch ist unter dieser Nummer keine Datei angehängt.',
  tooLong: 'Die Datei ist zu groß für einen Wareneingang.',
  noOrder:
    'Keine offene Bestellung enthält diese Artikelnummern. Die Person bucht den Wareneingang auf der Bestellung selbst.',
  severalOrders:
    'Mehrere offene Bestellungen passen gleich gut. Die Person bucht den Wareneingang auf der richtigen Bestellung selbst.',
  nothingOpen: 'Keine dieser Positionen ist in der Bestellung noch offen.',
} as const;

/** The one open order that carries most of the numbers; a refusal when none or several do. */
async function matchingOrder(ctx: ActionContext, numbers: string[]) {
  const orders = await readReceivableOrdersByArticle(ctx.orgId, numbers);
  if (!orders) return { status: 'failed' } as const;
  const best = Math.max(0, ...[...orders.values()].map((carried) => carried.size));
  const [orderId, ...others] = [...orders].flatMap(([id, carried]) => (carried.size === best ? [id] : []));
  if (best === 0 || !orderId) return { status: 'refused', message: MESSAGES.noOrder } as const;
  if (others.length > 0) return { status: 'refused', message: MESSAGES.severalOrders } as const;
  const read = await readPurchaseOrderFor(ctx.orgId, orderId);
  if (!read.success) return { status: 'failed' } as const;
  if (!canReceivePurchaseOrder(read.order.state))
    return { status: 'refused', message: MESSAGES.noOrder } as const;
  return { status: 'ok', order: read.order } as const;
}

/** Whether a turn of this thread already proposed a receipt that waits: one card books one receipt. */
async function receiptWaits(ctx: ActionContext, run: AiToolRun): Promise<boolean | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from('ai_approvals')
    .select('id')
    .eq('organization_id', ctx.orgId)
    .eq('thread_id', run.threadId)
    .eq('tool_name', 'wareneingang_vorschlagen')
    .eq('status', 'pending')
    .limit(1)
    .abortSignal(run.signal);
  return error ? null : data.length > 0;
}

/** The text rows of a stored, size-checked PDF; null for a photo or a PDF without a text layer. */
async function textRows(
  ctx: ActionContext,
  run: AiToolRun,
  file: { storage_path: string; mime_type: string },
) {
  if (file.mime_type !== 'application/pdf') return null;
  const bytes = await readStorageObject({
    organizationId: ctx.orgId,
    path: file.storage_path,
    abortSignal: run.signal,
  });
  if (bytes.byteLength > AI_UPLOAD_LIMITS.maxFileBytes) return 'too_long';
  return readPdfTextRows(bytes);
}

/**
 * Copies the approved receipt's Lieferschein to a new document's folder before the decision, which
 * files the copy as the receipt's original in its transaction (KI-18b). The key is queued for the
 * storage purge first, as an invoice original's is: unless a document row names it by then, the
 * purge deletes it after eight days, so a decision that never commits leaves no copy behind.
 * 'gone' when the file is: the booking then refuses. 'failed' when a read, the queue or the copy
 * failed, which a retry of the same card may get past.
 */
async function stageOriginal(
  ctx: ActionContext,
  boundValue: unknown,
): Promise<AiApprovalStage | 'gone' | 'failed'> {
  const parsed = bound.safeParse(boundValue);
  if (!parsed.success) return 'gone';
  const admin = createSupabaseAdminClient();
  const file = await admin
    .from('ai_thread_files')
    .select('storage_path, file_name, mime_type')
    .eq('organization_id', ctx.orgId)
    .eq('user_id', ctx.userId)
    .eq('id', parsed.data.dateiId)
    .maybeSingle();
  if (file.error) {
    logError('wareneingangVorschlagen: original file read failed', file.error);
    return 'failed';
  }
  if (!file.data) return 'gone';
  const documentId = randomUUID();
  const path = buildDocumentStoragePath({
    organizationId: ctx.orgId,
    documentId,
    fileName: file.data.file_name,
  });
  const queued = await admin.rpc('queue_storage_purge', { p_organization_id: ctx.orgId, p_paths: [path] });
  if (queued.error) {
    logError('wareneingangVorschlagen: original not queued', queued.error);
    return 'failed';
  }
  try {
    await copyStorageObject({
      organizationId: ctx.orgId,
      sourcePath: file.data.storage_path,
      targetPath: path,
      contentType: file.data.mime_type,
    });
  } catch (error) {
    logError('wareneingangVorschlagen: original not copied', error);
    return 'failed';
  }
  return {
    staged: { documentId, storagePath: path },
    unstage: () => discardStorageObjects({ organizationId: ctx.orgId, paths: [path] }),
  };
}

export const wareneingangVorschlagen = defineTool({
  name: 'wareneingang_vorschlagen',
  label: 'Wareneingang vorschlagen',
  doing: () => 'Bereitet den Wareneingang vor',
  description:
    'Schlägt nach lieferschein_lesen den Wareneingang zur passenden offenen Bestellung vor, Positionen wie gelesen. Gebucht wird erst nach Bestätigung der Karte.',
  input,
  roles: ['admin', 'buero'],
  control: 'confirm',
  audit: 'domain_history',
  idempotency: 'approval_key',
  dataClasses: ['document', 'article', 'work'],
  writesMemory: false,
  approval: {
    input: bound,
    correction,
    fits(boundValue, corrected) {
      const proposal = bound.safeParse(boundValue);
      const lines = correction.safeParse(corrected);
      return (
        proposal.success &&
        lines.success &&
        lines.data.length === proposal.data.positionen.length &&
        lines.data.every(
          (line, index) => line.bestellpositionId === proposal.data.positionen[index]?.bestellpositionId,
        )
      );
    },
    stage: stageOriginal,
  },
  async execute(values, ctx, run) {
    const numbers = values.positionen.map((position) => position.artikelnummer);
    if (new Set(numbers).size !== numbers.length) return { status: 'refused', message: MESSAGES.twice };
    // postgrest-js does not escape a quote or backslash inside an `in` list (lib/inventory/delivery-articles.ts).
    if (numbers.some((entry) => /["\\]/.test(entry))) return { status: 'refused', message: MESSAGES.number };
    const waits = await receiptWaits(ctx, run);
    if (waits === null) return { status: 'failed' };
    if (waits) return { status: 'refused', message: MESSAGES.waiting };
    const file = await readThreadFile(ctx, run, values.datei);
    if (file === 'failed' || run.signal.aborted) return { status: 'failed' };
    if (!file) return { status: 'refused', message: MESSAGES.noFile };
    if (file.size_bytes > AI_UPLOAD_LIMITS.maxFileBytes)
      return { status: 'refused', message: MESSAGES.tooLong };
    const found = await matchingOrder(ctx, numbers);
    if (found.status !== 'ok') return found;
    const { order } = found;
    const rows = await textRows(ctx, run, file);
    if (rows === 'too_long') return { status: 'refused', message: MESSAGES.tooLong };
    if (run.signal.aborted) return { status: 'failed' };

    const notes: string[] = [];
    const lines = values.positionen.flatMap((position) => {
      const carried = order.lines.filter((line) => line.supplierArticleNumber === position.artikelnummer);
      const [line, twice] = carried;
      const proposed = line && !twice ? proposedLine(position, line, rows) : null;
      if (!proposed)
        notes.push(
          `${position.artikelnummer}: ${
            !line ? 'nicht in dieser Bestellung' : twice ? 'mehrmals in der Bestellung' : 'dort nicht offen'
          }; nicht im Vorschlag.`,
        );
      return proposed && line ? [{ proposed, received: line.receivedBaseQuantity }] : [];
    });
    if (lines.length === 0) return { status: 'refused', message: MESSAGES.nothingOpen };
    if (!rows)
      notes.unshift(
        'Diese Datei hat keinen Text, mit dem die Mengen verglichen werden konnten. Prüf jede Menge am Lieferschein.',
      );

    const card: AiApprovalProposal = {
      title: `Wareneingang von ${order.supplierName}`,
      kind: 'goods_receipt',
      fields: [
        {
          label: 'Bestellung',
          value: [order.supplierOrderNumber, order.kommission].filter(Boolean).join(' · ') || 'ohne Nummer',
        },
        { label: order.target.kind === 'location' ? 'In das Lager' : 'Auf', value: order.target.label },
        ...(values.lieferscheinnummer ? [{ label: 'Lieferschein', value: values.lieferscheinnummer }] : []),
      ],
      receipt: { lines: lines.map((entry) => entry.proposed), notes: notes.slice(0, 5) },
    };
    return {
      status: 'confirm',
      card,
      bound: {
        dateiId: file.id,
        bestellungId: order.id,
        lieferscheinnummer: values.lieferscheinnummer || null,
        positionen: lines.map(({ proposed }) => ({
          bestellpositionId: proposed.orderLineId,
          menge: proposed.quantity,
          einheit: proposed.unit,
        })),
        erhalten: lines.map(({ proposed, received }) => ({
          bestellpositionId: proposed.orderLineId,
          menge: received,
        })),
      },
    };
  },
  approved: () => {
    revalidatePath('/inventar', 'layout');
    revalidatePath('/auftraege', 'layout');
  },
});
