import { readAccountingExportFiles } from '@/lib/datev/read-export';
import { buildStoredZip } from '@/lib/format/csv-zip';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { uuidSchema } from '@/lib/validation/uuid';

const privateHeaders = { 'Cache-Control': 'private, no-store' };

const STATUS: Readonly<Record<string, number>> = {
  invalid_input: 400,
  not_authenticated: 401,
  accounting_export_not_found: 404,
  accounting_export_kind_not_supported: 409,
  accounting_export_totals_differ: 500,
  datev_values_refused: 500,
  load_failed: 503,
  unavailable: 503,
};

/** The code, and for refused values their places. Any other code is a caller without an office role. */
function failed(failure: { error: string; file?: string; refusals?: readonly unknown[] }): Response {
  const { error, file, refusals } = failure;
  return Response.json({ error, file, refusals }, { status: STATUS[error] ?? 403, headers: privateHeaders });
}

/**
 * Downloads an accounting batch as one ZIP of its DATEV-format files (werk-flow/werkflow-planning#1068),
 * for Admin and Büro of its organization: `?stapel=<id>`. It changes nothing, not even the batch's state.
 */
export async function GET(request: Request): Promise<Response> {
  try {
    const caller = await resolveManagerContext();
    if (!caller.success) return failed(caller);
    const exportId = uuidSchema.safeParse(new URL(request.url).searchParams.get('stapel'));
    if (!exportId.success) return failed({ error: 'invalid_input' });
    const result = await readAccountingExportFiles(caller.context, exportId.data);
    if (!result.success) return failed(result);
    return new Response(Buffer.from(buildStoredZip(result.files)), {
      headers: {
        ...privateHeaders,
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${result.fileName}"`,
      },
    });
  } catch (error) {
    logError('accountingExportRoute: download failed', error);
    return failed({ error: 'unavailable' });
  }
}
