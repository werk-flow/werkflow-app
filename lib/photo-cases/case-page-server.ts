import 'server-only';

import { formatSiteAddress } from '@/lib/clients/types';
import { getDocumentViewSignedUrl } from '@/lib/documents/actions';
import {
  anyLabelReadFailed,
  readLabelWave,
  readRequestRow,
  type LabelWave,
} from '@/lib/requests/detail-reads';
import {
  offerDetailHref,
  requestWorkHref,
  toClientRequest,
  WORK_TARGET_KIND_LABELS,
  type WorkTargetKind,
} from '@/lib/requests/types';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { readCompleteRows, ROW_PAGE_SIZE } from '@/lib/supabase/query-batches';
import { z } from '@/lib/zod';
import type { Tables } from '@werkflow/database-types';
import {
  missingMotifs,
  photoCheckWords,
  type CasePhoto,
  type PhotoCaseDetail,
  type SentPhotoCase,
} from './case-page';
import { PHOTO_TOPIC_LABELS, PHOTO_TOPICS } from './customer-form';
import { PHOTO_MOTIFS } from './customer-motifs';
import { countUnsentPhotos, photoCaseEntry } from './list-page-server';
import { PHOTO_READABILITIES } from './photo-check';
import { stageOf } from './stages';

type CaseRow = Tables<'photo_cases'>;

/** Whether the last link of the case ran out. The codes end earlier and only lead to a link. */
async function readLinkExpired(admin: AdminClient, row: CaseRow, readAt: Date): Promise<boolean> {
  const { data, error } = await admin
    .from('photo_case_tokens')
    .select('expires_at')
    .eq('organization_id', row.organization_id)
    .eq('case_id', row.id)
    .eq('kind', 'link')
    .order('expires_at', { ascending: false })
    .limit(1);
  if (error) throw new Error('photo_case_link_read_failed');
  return !data.some((link) => Date.parse(link.expires_at) > readAt.getTime());
}

/** Every photo of the case, also one of a motif the app no longer asks for. */
const readFiles = (admin: AdminClient, row: CaseRow) =>
  readCompleteRows(
    (from, to) =>
      admin
        .from('photo_case_files')
        .select('slot, title, readability, document_id, documents(deleted_at, current_version_number)')
        .eq('organization_id', row.organization_id)
        .eq('case_id', row.id)
        .order('id')
        .range(from, to),
    ROW_PAGE_SIZE,
  );
type CaseFile = NonNullable<Awaited<ReturnType<typeof readFiles>>['data']>[number];

const storedTopic = (row: CaseRow) => z.enum(PHOTO_TOPICS).parse(row.topic);

/** Why the customer's photo has no picture here: a new version is not what the check looked at. */
function goneFrom(document: CaseFile['documents']): CasePhoto['gone'] {
  if (document?.deleted_at != null) return 'trash';
  return document && document.current_version_number > 1 ? 'replaced' : null;
}

/** The photos in the order the customer was asked for them, each with its address from the document access. */
async function readPhotos(row: CaseRow, files: readonly CaseFile[]): Promise<CasePhoto[]> {
  const motifs = PHOTO_MOTIFS[storedTopic(row)];
  const position = (file: CaseFile) => {
    const index = motifs.findIndex(({ slot }) => slot === file.slot);
    return index < 0 ? motifs.length : index;
  };
  return Promise.all(
    files
      .toSorted((one, other) => position(one) - position(other))
      .flatMap(({ document_id: documentId, ...file }) => (documentId ? [{ ...file, documentId }] : []))
      .map(async ({ documentId, slot, title, readability, documents }) => {
        const gone = goneFrom(documents);
        const access = gone ? null : await getDocumentViewSignedUrl(documentId);
        return {
          documentId,
          title,
          check: photoCheckWords(
            z.enum(PHOTO_READABILITIES).nullable().parse(readability),
            motifs.find((motif) => motif.slot === slot)?.wanted,
          ),
          gone,
          url: access?.success ? access.signedUrl : null,
        };
      }),
  );
}

/** The Servicefall made of the Anfrage, and the existing work it was added to; it has one of each at most. */
const readFurtherWork = (admin: AdminClient, organizationId: string, requestId: string) =>
  Promise.all([
    admin
      .from('service_cases')
      .select('id, case_number')
      .eq('organization_id', organizationId)
      .eq('source_request_id', requestId)
      .maybeSingle(),
    admin
      .from('work_request_entries')
      .select(
        'jobs(id, job_number, title), projects(id, project_number, name), service_cases(id, case_number)',
      )
      .eq('organization_id', organizationId)
      .eq('request_id', requestId)
      .maybeSingle(),
  ]);

/** What the Anfrage became, linked under the name its own page gives it. */
function workOf(
  [, , , , , convertedJob, convertedProject, convertedOffer]: LabelWave,
  [convertedServiceCase, attached]: Awaited<ReturnType<typeof readFurtherWork>>,
): SentPhotoCase['work'] {
  const link = (kind: WorkTargetKind, id: string, number: string | null, name: string) => ({
    label: `${WORK_TARGET_KIND_LABELS[kind]} ${number ?? name}`,
    href: requestWorkHref({ kind, id, number }),
  });
  const offer = convertedOffer.data;
  if (offer) return { label: `Angebot ${offer.offer_number}`, href: offerDetailHref(offer.id) };
  const job = attached.data?.jobs ?? convertedJob.data;
  if (job) return link('job', job.id, job.job_number, job.title);
  const project = attached.data?.projects ?? convertedProject.data;
  if (project) return link('project', project.id, project.project_number, project.name);
  const serviceCase = attached.data?.service_cases ?? convertedServiceCase.data;
  return serviceCase ? link('service_case', serviceCase.id, serviceCase.case_number, '') : null;
}

/** What the customer sent, with its Anfrage as that one's own page reads it. */
async function readSent(admin: AdminClient, row: CaseRow, requestId: string): Promise<SentPhotoCase> {
  const organizationId = row.organization_id;
  const [files, stored, furtherWork, blocker] = await Promise.all([
    readFiles(admin, row),
    readRequestRow(admin, organizationId, requestId),
    readFurtherWork(admin, organizationId, requestId),
    admin.rpc('photo_case_deletion_blocker', { p_organization_id: organizationId, p_case_id: row.id }),
  ]);
  if (files.error || !stored.data || furtherWork[1].error || blocker.error)
    throw new Error('sent_photo_case_read_failed');
  const request = toClientRequest(stored.data);
  const [photos, labels] = await Promise.all([
    readPhotos(row, files.data),
    readLabelWave(admin, organizationId, request, []),
  ]);
  if (anyLabelReadFailed(labels, furtherWork[0])) throw new Error('photo_case_request_labels_failed');
  const [client, site] = labels;
  const topic = storedTopic(row);
  return {
    topic: PHOTO_TOPIC_LABELS[topic],
    photos,
    checked: files.data.some(({ readability }) => readability !== null),
    missingMotifs: missingMotifs(
      topic,
      files.data.map(({ slot }) => slot),
    ),
    request,
    client: client.data,
    siteAddress:
      (site.data &&
        formatSiteAddress({
          street: site.data.street,
          postalCode: site.data.postal_code,
          city: site.data.city,
        })) ||
      null,
    work: workOf(labels, furtherWork),
    deletionBlocker: blocker.data,
  };
}

/**
 * One customer's case, or null when the organization has none under this id. Internal reader: the page established
 * Admin or Büro of the released organization. A failed read throws, except for the address of a photo, which the
 * page can ask for again.
 */
export async function readPhotoCaseDetail(
  organizationId: string,
  caseId: string,
): Promise<PhotoCaseDetail | null> {
  const admin = createSupabaseAdminClient();
  const { data: row, error } = await admin
    .from('photo_cases')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('id', caseId)
    .maybeSingle();
  if (error) throw new Error('photo_case_read_failed');
  if (!row) return null;
  const readAt = new Date();
  const stage = stageOf(row);
  if (row.received_at === null) {
    const [photos, linkExpired] = await Promise.all([
      countUnsentPhotos(admin, organizationId, [row.id]),
      readLinkExpired(admin, row, readAt),
    ]);
    return {
      ...photoCaseEntry(row, stage, photos.get(row.id) ?? 0, readAt),
      stage,
      linkExpired,
      sent: null,
    };
  }
  if (row.request_id === null) throw new Error('sent_photo_case_without_request');
  const sent = await readSent(admin, row, row.request_id);
  return {
    ...photoCaseEntry(row, stage, 0, readAt),
    deletable: sent.deletionBlocker === null,
    stage,
    linkExpired: false,
    sent,
  };
}
