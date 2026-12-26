import { readOfferLetterhead } from '@/lib/company-profile/reads';
import { getCachedMemberships } from '@/lib/data/cached';
import { renderBusinessDocument } from '@/lib/document-rendering/render';
import { logReadFailure, withReadRequest } from '@/lib/data/read-request-cache';
import { resolveActionContext } from '@/lib/org/action-context';
import { readOfficeCase } from '@/lib/photo-cases/case-page-server';
import { casePdfName } from '@/lib/photo-cases/case-page';
import { photoCaseDocument } from '@/lib/photo-cases/case-pdf';
import { readCaseOriginal } from '@/lib/photo-cases/case-pdf-server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const headers = { 'Cache-Control': 'private, no-store' };
const unknownCase = () => new Response(null, { status: 404, headers });

export async function GET(
  request: Request,
  { params }: { params: Promise<{ caseId: string }> },
): Promise<Response> {
  return withReadRequest(request, async () => {
    try {
      const auth = await resolveActionContext();
      if (!auth.success) return unknownCase();
      const { context } = auth;
      const data = await readOfficeCase(context, (await params).caseId, 'pdf');
      if (!data || data === 'forbidden' || !data.sent) return unknownCase();
      const admin = createSupabaseAdminClient();
      const memberships = await getCachedMemberships(context.userId);
      const organization = memberships.find((m) => m.orgId === context.orgId);
      if (!organization) throw new Error('case_organization_missing');
      const profile = await readOfferLetterhead(admin, context, organization.name);
      if (!profile.success) throw new Error('case_letterhead_failed');
      const model = await photoCaseDocument(data.customerName, data.sent, profile.letterhead, (id) =>
        readCaseOriginal({ ...context, admin }, id, request.signal),
      );
      const bytes = await renderBusinessDocument(model);
      // Finish every read before committing the status. Stream views of the saved bytes without a second file-sized copy.
      let offset = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          const chunk = bytes.subarray(offset, offset + 65536);
          controller.enqueue(chunk);
          offset += chunk.length;
          if (offset === bytes.length) controller.close();
        },
      });
      return new Response(stream, {
        headers: {
          ...headers,
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="${casePdfName(data.sent.request.requestNumber)}"`,
        },
      });
    } catch (error) {
      logReadFailure('automationen.case_pdf_failed', error);
      return new Response(null, { status: 500, headers });
    }
  });
}
