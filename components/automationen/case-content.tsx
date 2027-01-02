'use client';

import { Trash2 } from 'lucide-react';
import { useState } from 'react';

import { RequestStatusBadge } from '@/components/anfragen/request-badges';
import { requestOutcome } from '@/components/anfragen/request-outcome-notices';
import { contactActions } from '@/components/shared/contact-actions';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { MetadataValueRow } from '@/components/shared/metadata-value-row';
import { section, type RecordGroups } from '@/components/shared/record-groups';
import { RecordPage } from '@/components/shared/record-page';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { InlinePending } from '@/components/ui/inline-pending';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { TextLink } from '@/components/ui/text-link';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { loadDocument } from '@/lib/navigation/document-load';
import {
  openCaseWords,
  type AnsweredRequest,
  type PhotoCaseDetail,
  type SentPhotoCase,
} from '@/lib/photo-cases/case-page';
import { PHOTO_CASE_DELETE_FAILED, PHOTO_CASE_REFUSALS, PHOTO_CHECK_NOTE } from '@/lib/photo-cases/messages';
import { furtherLinkAction, PHOTO_CASE_STAGE_DATE_WORDS } from '@/lib/photo-cases/stages';
import { requestDetailHref } from '@/lib/requests/types';
import { phoneHref } from '@/lib/ui/contact-links';
import { PHONE_KIND } from '@/lib/ui/forgiving-input';
import { cn, formatGermanDate } from '@/lib/utils';
import { describeFailure } from '@werkflow/copy/action-messages';
import { ASK_CUSTOMER, caseBack, CLOSE_CASE, CONVERT_CASE } from './case-frame';
import { CaseFailed } from './case-failed';
import { OPEN_REQUEST_FOCUS, OpenRequest, useOpenRequest } from './case-open-request';
import { useCasePdf } from './case-pdf';
import { CasePhotos } from './case-photos';
import { PHOTO_CASE_LIVE_TABLES } from './live-tables';
import { usePhotoLinkDialog } from './photo-link-dialog';
import { useLastGoodData } from './use-last-good-data';

const lazyConvertDialog = lazyDialog(() =>
  import('@/components/anfragen/convert-request-dialog').then((mod) => mod.ConvertRequestDialog),
);
const lazyCloseDialog = lazyDialog(() =>
  import('@/components/anfragen/close-request-dialog').then((mod) => mod.CloseRequestDialog),
);
const lazyAskDialog = lazyDialog(() => import('./case-request-dialogs').then((mod) => mod.AskCustomerDialog));
const lazyLinkDialog = lazyDialog(() => import('./case-request-dialogs').then((mod) => mod.PhotoLinkDialog));
const lazyDeleteDialog = lazyDialog(() =>
  import('./delete-photo-case-dialog').then((mod) => mod.DeletePhotoCaseDialog),
);

/** The case with its Anfrage, the customer and the work that one names, what can keep it, and its photos. */
const LIVE_TABLES = [
  ...PHOTO_CASE_LIVE_TABLES,
  'client_contacts',
  'client_follow_ups',
  'client_sites',
  'clients',
  'document_links',
  'documents',
  'installed_equipment',
  'job_assignments',
  'jobs',
  'offers',
  'personnel_document_releases',
  'personnel_documents',
  'profile_signals',
  'projects',
  'service_cases',
] as const;

type CaseDialog = 'convert' | 'ask' | 'close' | 'delete';
type CaseSections = Pick<RecordGroups, 'facts' | 'main'>;
type Section = NonNullable<RecordGroups['main']>[number];

/** The number as a call link's target, if somebody can be reached at it. */
function callHref(phone: string | null): string | null {
  const { value, invalid } = PHONE_KIND.normalize(phone ?? '');
  return value && !invalid ? phoneHref(value) : null;
}

/** Hidden while neither the office nor the customer gave a number. The address stands in the header. */
function contactSections(phone: string | null): Section[] {
  if (!phone) return [];
  const href = callHref(phone);
  return [
    section(
      'kontakt',
      'Kontakt',
      <p className="text-sm">{href ? <TextLink href={href}>{phone}</TextLink> : phone}</p>,
    ),
  ];
}

/** What the office asked for and what came for it. */
function answerSection(
  organizationId: string,
  { id, wanted, askedAt, answeredAt, text, photos }: AnsweredRequest,
): Section {
  return section(
    `nachgereicht-${id}`,
    `Nachgereicht am ${formatGermanDate(answeredAt)}`,
    <div className="grid gap-4 text-sm">
      <div className="grid gap-1 text-action text-muted-foreground">
        <p>Angefordert am {formatGermanDate(askedAt)}:</p>
        <p className="whitespace-pre-wrap wrap-anywhere">{wanted}</p>
      </div>
      {text && <p className="whitespace-pre-wrap wrap-anywhere">{text}</p>}
      {photos.length > 0 && <CasePhotos organizationId={organizationId} photos={photos} />}
    </div>,
  );
}

const WRITTEN = 'whitespace-pre-wrap wrap-anywhere';

/** The customer's own words, then each question with its answer, then what the office added below them. */
function Concern({ topic, words, answers, below }: { topic: string } & SentPhotoCase['concern']) {
  return (
    <div className="grid gap-3 text-sm" data-focus-key={OPEN_REQUEST_FOCUS} tabIndex={-1}>
      <div className="grid gap-1">
        <p className="font-semibold">{topic}</p>
        {words && <p className={WRITTEN}>{words}</p>}
        {!words && answers.length === 0 && (
          <p className="text-muted-foreground">Der Kunde hat nichts dazu geschrieben.</p>
        )}
      </div>
      {answers.map((answer) => (
        <MetadataValueRow
          key={answer.label}
          field={answer}
          compact={false}
          loading={false}
          isEditable={false}
        />
      ))}
      {below && <p className={WRITTEN}>{below}</p>}
    </div>
  );
}

/** Everything a customer or the office wrote stands here as plain text. `open` is the section of an open request. */
function sentSections(
  { request, deletionBlocker, ...sent }: SentPhotoCase,
  open: Section | null,
): CaseSections {
  return {
    facts: [
      ...contactSections(request.callerPhone),
      section(
        'anfrage',
        'Anfrage',
        <div className="grid gap-1 text-sm">
          <p>
            <TextLink href={requestDetailHref(request.id)}>
              {request.requestNumber ?? 'Anfrage öffnen'}
            </TextLink>
          </p>
          {deletionBlocker && (
            <p className="text-action text-muted-foreground">
              {describeFailure(deletionBlocker, PHOTO_CASE_REFUSALS, PHOTO_CASE_DELETE_FAILED)}
            </p>
          )}
        </div>,
      ),
    ],
    main: [
      ...(open ? [open] : []),
      ...sent.answers.map((answer) => answerSection(request.organizationId, answer)),
      section('anliegen', 'Anliegen', <Concern topic={sent.topic} {...sent.concern} />),
      section(
        'fotos',
        'Fotos',
        <CasePhotos
          organizationId={request.organizationId}
          photos={sent.photos}
          missing={sent.missingMotifs}
          {...(sent.answers.some(({ photos }) => photos.length > 0) && {
            empty: 'Von der ersten Sendung gibt es kein Foto.',
          })}
        />,
        {
          count: sent.photos.length,
          ...(sent.checked && { note: PHOTO_CHECK_NOTE }),
        },
      ),
    ],
  };
}

/** Where an unsent case stands, and the further link that moves it on. */
function openSections(data: PhotoCaseDetail, disabled: boolean, onFurtherLink: () => void): CaseSections {
  const { label, remind } = furtherLinkAction(data);
  return {
    facts: contactSections(data.customerPhone),
    main: [
      section(
        'stand',
        'Stand',
        <div className="grid justify-items-start gap-4 text-sm">
          <p>{openCaseWords(data)}</p>
          <Button
            type="button"
            variant={remind ? 'default' : 'outline'}
            className={cn(remind && 'w-full md:w-auto')}
            disabled={disabled}
            onPointerEnter={lazyLinkDialog.preload}
            onPointerDown={lazyLinkDialog.preload}
            onFocus={lazyLinkDialog.preload}
            onClick={onFurtherLink}
          >
            {label}
          </Button>
        </div>,
      ),
    ],
  };
}

function photoCaseSections(
  data: PhotoCaseDetail,
  request: ReturnType<typeof useOpenRequest>,
  disabled: boolean,
  onFurtherLink: () => void,
): CaseSections {
  const { sent } = data;
  if (!sent) return openSections(data, disabled, onFurtherLink);
  const { missing } = request;
  return sentSections(
    sent,
    missing &&
      section(
        'angefordert',
        'Noch angefordert',
        <OpenRequest
          // A replacement must close the confirmation before the office can withdraw what it has not read.
          key={missing.id}
          missing={missing}
          words={openCaseWords(data)}
          linkLabel={furtherLinkAction(data).label}
          disabled={disabled}
          error={request.error}
          preloadLink={lazyLinkDialog.preload}
          onFurtherLink={onFurtherLink}
          onWithdraw={(open) => void request.withdraw(open)}
        />,
      ),
  );
}

/** Under the header: a saved change on its way back, a refresh that failed, and why a withdrawal was refused. */
function PhotoCaseFeedback({
  settling,
  refreshFailed,
  failure,
}: {
  settling: boolean;
  refreshFailed: boolean;
  failure: string | null;
}) {
  const { refresh } = useRouterRefresh();
  return (
    <>
      <InlinePending active={settling} label="Anfrage wird gespeichert" className="mt-2" />
      <ErrorText className="mt-3">{failure}</ErrorText>
      {refreshFailed && (
        <div className="mt-3">
          <StaleRegion stale onRetry={async () => refresh()}>
            {null}
          </StaleRegion>
        </div>
      )}
    </>
  );
}

/** Whether the Anfrage is open: only then the office makes work of it, closes it or asks for more. */
const isAskable = ({ request }: SentPhotoCase): boolean =>
  request.status === 'offen' || request.status === 'in_klaerung';

/** The conversion and the closing of the case's Anfrage as its own page has them, the deletion and a further link. */
function CaseDialogs({
  organizationId,
  data,
  open,
  onOpenChange,
  onSaved,
  onAsked,
  link,
}: {
  organizationId: string;
  data: PhotoCaseDetail;
  open: CaseDialog | null;
  onOpenChange: (dialog: CaseDialog | null) => void;
  onSaved: () => void;
  onAsked: () => void;
  link: ReturnType<typeof usePhotoLinkDialog>;
}) {
  const { sent } = data;
  const change = (dialog: CaseDialog) => (next: boolean) => onOpenChange(next ? dialog : null);
  return (
    <>
      {sent && (
        <>
          <lazyConvertDialog.Dialog
            request={sent.request}
            requestClient={sent.client}
            requestSiteAddress={sent.siteAddress}
            open={open === 'convert'}
            onOpenChange={change('convert')}
            onSaved={onSaved}
          />
          <lazyCloseDialog.Dialog
            requestId={sent.request.id}
            open={open === 'close'}
            onOpenChange={change('close')}
            onSaved={onSaved}
          />
        </>
      )}
      {open === 'ask' && sent && (
        <lazyAskDialog.Dialog
          organizationId={organizationId}
          caseId={data.id}
          missing={sent.missing}
          askable={isAskable(sent)}
          open
          onOpenChange={change('ask')}
          onIssued={(issued) => {
            onOpenChange(null);
            onAsked();
            link.show({ ...data, link: issued });
          }}
        />
      )}
      {open === 'delete' && (
        <lazyDeleteDialog.Dialog
          organizationId={organizationId}
          photoCase={data}
          sent={sent}
          open
          onOpenChange={change('delete')}
          onDeleted={() => {
            // The page of a deleted case is not found, so it is left with a full load.
            loadDocument(`${caseBack.href}?geloescht=1`);
            return untilPageLeaves();
          }}
        />
      )}
      {link.step && link.step.kind !== 'form' && (
        <lazyLinkDialog.Dialog
          open
          step={link.step}
          onOpenChange={(next) => !next && link.close()}
          onRetry={link.issueFurther}
        />
      )}
    </>
  );
}

type CasePageProps = { organizationId: string; caseId: string };

/** One customer's case. `data` is null when the read failed; a failed refresh keeps the last one on screen. */
export function CaseContent({ data, ...props }: CasePageProps & { data: PhotoCaseDetail | null }) {
  const key = `${props.organizationId}:${props.caseId}`;
  const shown = useLastGoodData(key, data)(key);
  return shown ? (
    <LoadedCase organizationId={props.organizationId} data={shown} refreshFailed={!data} />
  ) : (
    <CaseFailed />
  );
}

/** The next step of an open Anfrage, or how it ended. */
function caseNextStep(
  sent: SentPhotoCase,
  disabled: boolean,
  onOpen: (dialog: CaseDialog) => void,
): Extract<RecordGroups, { kind: 'ready' }>['next'] {
  if (!isAskable(sent)) return requestOutcome(sent);
  return {
    title: 'Nächster Schritt: Arbeit planen',
    action: {
      ...CONVERT_CASE,
      id: 'umwandeln',
      disabled,
      preload: lazyConvertDialog.preload,
      onClick: () => onOpen('convert'),
    },
    secondary: [
      {
        ...ASK_CUSTOMER,
        id: 'anfordern',
        disabled,
        preload: lazyAskDialog.preload,
        onClick: () => onOpen('ask'),
      },
      {
        ...CLOSE_CASE,
        id: 'schliessen',
        disabled,
        preload: lazyCloseDialog.preload,
        onClick: () => onOpen('close'),
      },
    ],
  };
}

function LoadedCase({
  organizationId,
  data: read,
  refreshFailed,
}: {
  organizationId: string;
  data: PhotoCaseDetail;
  refreshFailed: boolean;
}) {
  useRealtimeRouterRefresh({ tables: LIVE_TABLES });
  const [open, setOpen] = useState<CaseDialog | null>(null);
  const link = usePhotoLinkDialog(organizationId);
  const { run: settle, isPending: settling } = usePendingTask();
  const waitForChange = useSettleOnChange(read);
  const request = useOpenRequest(organizationId, read.id, read.sent?.missing ?? null);
  const sent = read.sent && { ...read.sent, missing: request.missing };
  const data = { ...read, sent };
  const disabled = settling || refreshFailed || request.withdrawing;
  const pdf = useCasePdf(read, disabled);
  const address = sent && (sent.siteAddress ?? sent.request.callerAddress);
  const next = sent && caseNextStep(sent, disabled, setOpen);
  return (
    <>
      <RecordPage
        variant="standard"
        back={caseBack}
        number={data.customerName}
        state={{
          kind: 'ready',
          title: data.customerName,
          ...(pdf && { action: pdf.action }),
          ...(sent && { badges: <RequestStatusBadge status={sent.request.status} /> }),
          customer: sent
            ? `Abgeschickt am ${formatGermanDate(sent.sentAt)}`
            : `${PHOTO_CASE_STAGE_DATE_WORDS[data.stage]} ${formatGermanDate(data.stageDate)}`,
          address,
          feedback: (
            <PhotoCaseFeedback
              settling={settling || request.withdrawing}
              refreshFailed={refreshFailed}
              failure={request.goneError}
            />
          ),
          quick: contactActions({
            person: data.customerName,
            callHref: callHref(sent ? sent.request.callerPhone : data.customerPhone),
            address,
          }),
          menu: data.deletable
            ? [
                {
                  id: 'loeschen',
                  label: 'Löschen',
                  icon: Trash2,
                  danger: true,
                  disabled,
                  preload: lazyDeleteDialog.preload,
                  onClick: () => setOpen('delete'),
                },
              ]
            : [],
          ...(next && { next }),
          ...photoCaseSections(data, request, disabled, () => void link.issueFurther(data)),
        }}
      />
      {pdf?.dialog}
      <CaseDialogs
        organizationId={organizationId}
        data={data}
        open={open}
        onOpenChange={setOpen}
        onSaved={() => void settle(waitForChange)}
        onAsked={request.dismissFailure}
        link={link}
      />
    </>
  );
}
