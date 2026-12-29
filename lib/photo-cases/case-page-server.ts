import 'server-only';

import { photoCheckCopiesValues } from '@/lib/ai/extract/customer-photo';
import { formatSiteAddress } from '@/lib/clients/types';
import { getDocumentViewSignedUrl } from '@/lib/documents/actions';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { ActionContext } from '@/lib/org/action-context';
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
import { formatGermanDate } from '@/lib/utils';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import {
  concernOf,
  missingMotifs,
  photoCheckWords,
  photoReading,
  type CasePhoto,
  type AnsweredRequest,
  type PhotoCaseDetail,
  type SentPhotoCase,
} from './case-page';
import { PHOTO_TOPIC_LABELS, PHOTO_TOPICS } from './customer-form';
import { PHOTO_MOTIFS } from './customer-motifs';
import {
  countUnsentPhotos,
  PHOTO_CASE_COLUMNS,
  photoCaseEntry,
  photoCaseProgressSchema,
  type PhotoCaseProgress,
} from './list-page-server';
import { PHOTO_READABILITIES } from './photo-check';
import { isAutomationReleasedFor } from './release-gate';
import { stageOf } from './stages';

/**
 * Whether the last link for what is still to be sent ran out. While a request is open, only a link that leads to it
 * counts: none of the first round, of an answered request or of one the office took back. The codes end earlier and
 * only lead to a link.
 */
async function readLinkExpired(admin: AdminClient, row: PhotoCaseProgress, readAt: Date): Promise<boolean> {
  let links = admin
    .from('photo_case_tokens')
    .select('expires_at, photo_case_rounds(id)')
    .eq('organization_id', row.organization_id)
    .eq('case_id', row.id)
    .eq('kind', 'link');
  if (row.open_round_id)
    links = links
      .not('photo_case_rounds', 'is', null)
      .is('photo_case_rounds.answered_at', null)
      .is('photo_case_rounds.withdrawn_at', null);
  const { data, error } = await links.order('expires_at', { ascending: false }).limit(1);
  if (error) throw new Error('photo_case_link_read_failed');
  return !data.some((link) => Date.parse(link.expires_at) > readAt.getTime());
}

const FILE_COLUMNS = 'title, document_id, created_at, documents(deleted_at, current_version_number)';

/** Every photo of the first round, also one of a motif the app no longer asks for. */
const readFiles = (admin: AdminClient, row: PhotoCaseProgress) =>
  readCompleteRows(
    (from, to) =>
      admin
        .from('photo_case_files')
        .select(`${FILE_COLUMNS}, slot, readability, manufacturer, model, built_year, error_code`)
        .eq('organization_id', row.organization_id)
        .eq('case_id', row.id)
        .is('round_id', null)
        .order('id')
        .range(from, to),
    ROW_PAGE_SIZE,
  );
type CaseFile = NonNullable<Awaited<ReturnType<typeof readFiles>>['data']>[number];

/**
 * What the office asked for after the first sending, the last one first. An answer and its photos come from one
 * statement: read apart, one that arrives in between would show without its photos and count as read for the deletion.
 */
const readRounds = (admin: AdminClient, row: PhotoCaseProgress) =>
  readCompleteRows(
    (from, to) =>
      admin
        .from('photo_case_rounds')
        .select(`id, wanted, asked_at, answered_at, ended_at, answer, photo_case_files(${FILE_COLUMNS})`)
        .eq('organization_id', row.organization_id)
        .eq('case_id', row.id)
        .order('asked_at', { ascending: false })
        .order('id')
        .range(from, to),
    ROW_PAGE_SIZE,
  );
type CaseRound = NonNullable<Awaited<ReturnType<typeof readRounds>>['data']>[number];

const storedTopic = (row: PhotoCaseProgress) => z.enum(PHOTO_TOPICS).parse(row.topic);

/** Why the customer's photo has no picture here: a new version is not what the check looked at. */
function goneFrom(document: CaseFile['documents']): CasePhoto['gone'] {
  if (document?.deleted_at != null) return 'trash';
  return document && document.current_version_number > 1 ? 'replaced' : null;
}

type Destination = 'page' | 'pdf';

/** Only the browser needs signed URLs. The PDF checks document access when it reads an original. */
const withAddresses = <File extends Pick<CaseFile, 'document_id' | 'documents' | 'title'>>(
  destination: Destination,
  files: readonly File[],
  caption: (file: File, gone: CasePhoto['gone']) => Pick<CasePhoto, 'note' | 'reading'>,
): Promise<CasePhoto[]> =>
  Promise.all(
    files
      .flatMap((file) => (file.document_id ? [{ file, documentId: file.document_id }] : []))
      .map(async ({ file, documentId }) => {
        const gone = goneFrom(file.documents);
        const access = gone || destination === 'pdf' ? null : await getDocumentViewSignedUrl(documentId);
        return {
          documentId,
          title: file.title,
          ...caption(file, gone),
          gone,
          url: access?.success ? access.signedUrl : null,
        };
      }),
  );

/** The photos of the first round in the order the customer was asked for them. */
function readPhotos(
  row: PhotoCaseProgress,
  files: readonly CaseFile[],
  destination: Destination,
): Promise<CasePhoto[]> {
  const motifs = PHOTO_MOTIFS[storedTopic(row)];
  const position = (file: CaseFile) => {
    const index = motifs.findIndex(({ slot }) => slot === file.slot);
    return index < 0 ? motifs.length : index;
  };
  return withAddresses(
    destination,
    files.toSorted((one, other) => position(one) - position(other)),
    (file, gone) => ({
      note: photoCheckWords(
        z.enum(PHOTO_READABILITIES).nullable().parse(file.readability),
        motifs.find((motif) => motif.slot === file.slot)?.wanted,
      ),
      reading: photoReading(file, gone, photoCheckCopiesValues(file.slot)),
    }),
  );
}

/** What the customer sent for each further request, also for one that was replaced while they answered. */
function readAnswers(rounds: readonly CaseRound[], destination: Destination): Promise<AnsweredRequest[]> {
  return Promise.all(
    rounds
      .flatMap(({ answered_at: answeredAt, ...round }) => (answeredAt ? [{ ...round, answeredAt }] : []))
      .toSorted((one, other) => Date.parse(other.answeredAt) - Date.parse(one.answeredAt))
      .map(async ({ id, wanted, asked_at: askedAt, answeredAt, answer, photo_case_files: files }) => {
        const day = formatGermanDate(answeredAt);
        const photos = await withAddresses(
          destination,
          files.toSorted((one, other) => one.title.localeCompare(other.title, 'de', { numeric: true })),
          // The section names the day everything was sent; a photo may have come before.
          ({ created_at }) => {
            const came = formatGermanDate(created_at);
            return { note: came === day ? null : `Vom ${came}`, reading: null };
          },
        );
        return { id, wanted, askedAt, answeredAt, text: answer, photos };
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
async function readSent(
  admin: AdminClient,
  row: PhotoCaseProgress,
  destination: Destination,
  { requestId, sentAt }: { requestId: string; sentAt: string },
): Promise<SentPhotoCase> {
  const organizationId = row.organization_id;
  const [files, rounds, stored, furtherWork, blocker] = await Promise.all([
    readFiles(admin, row),
    readRounds(admin, row),
    readRequestRow(admin, organizationId, requestId),
    readFurtherWork(admin, organizationId, requestId),
    admin.rpc('photo_case_deletion_blocker', { p_organization_id: organizationId, p_case_id: row.id }),
  ]);
  if (files.error || rounds.error || !stored.data || furtherWork[1].error || blocker.error)
    throw new Error('sent_photo_case_read_failed');
  const request = toClientRequest(stored.data);
  const [photos, answers, labels] = await Promise.all([
    readPhotos(row, files.data, destination),
    readAnswers(rounds.data, destination),
    readLabelWave(admin, organizationId, request, []),
  ]);
  if (anyLabelReadFailed(labels, furtherWork[0])) throw new Error('photo_case_request_labels_failed');
  const [client, site] = labels;
  const topic = storedTopic(row);
  // Match the progress view again: an answer, replacement or withdrawal may have arrived in between.
  const open = rounds.data.find(
    ({ id, answered_at, ended_at }) => id === row.open_round_id && answered_at === null && ended_at === null,
  );
  return {
    sentAt,
    topic: PHOTO_TOPIC_LABELS[topic],
    photos,
    checked: files.data.some(({ readability }) => readability !== null),
    missingMotifs: missingMotifs(
      topic,
      files.data.map(({ slot }) => slot),
    ),
    request,
    concern: concernOf(request.details, answers),
    answers,
    missing: open ? { id: open.id, wanted: open.wanted, askedAt: open.asked_at } : null,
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

/** The page redirects a non-office member. The PDF answers every refusal like an unknown case. */
export async function readOfficeCase(
  membership: Pick<ActionContext, 'role' | 'orgId'>,
  caseId: string,
  destination: Destination,
): Promise<PhotoCaseDetail | null> {
  if (!canDoOfficeWork(membership.role)) return null;
  if (!uuidSchema.safeParse(caseId).success || !(await isAutomationReleasedFor(membership.orgId)))
    return null;
  const organizationId = membership.orgId;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('photo_case_progress')
    .select(PHOTO_CASE_COLUMNS)
    .eq('organization_id', organizationId)
    .eq('id', caseId)
    .maybeSingle();
  if (error) throw new Error('photo_case_read_failed');
  if (!data) return null;
  const row = photoCaseProgressSchema.parse(data);
  if (destination === 'pdf' && row.sent_at === null) return null;
  if (row.sent_at !== null && row.request_id === null) throw new Error('sent_photo_case_without_request');
  const readAt = new Date();
  const stage = stageOf(row);
  const awaits = row.received_at === null;
  const [photos, linkExpired, sent] = await Promise.all([
    awaits ? countUnsentPhotos(admin, organizationId, [row.id]) : null,
    awaits && readLinkExpired(admin, row, readAt),
    row.request_id !== null && row.sent_at !== null
      ? readSent(admin, row, destination, { requestId: row.request_id, sentAt: row.sent_at })
      : null,
  ]);
  return {
    ...photoCaseEntry(row, stage, photos?.get(row.id) ?? 0, readAt),
    deletable: !sent || sent.deletionBlocker === null,
    stage,
    linkExpired,
    sent,
  };
}
