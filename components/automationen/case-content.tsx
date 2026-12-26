'use client';

import { Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { RequestStatusBadge } from '@/components/anfragen/request-badges';
import { requestOutcome } from '@/components/anfragen/request-outcome-notices';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { RecordAction } from '@/components/shared/record-actions';
import type { RecordGroups } from '@/components/shared/record-groups';
import { RecordPage } from '@/components/shared/record-page';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { TextLink } from '@/components/ui/text-link';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { untilPageLeaves, usePendingTask } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { loadDocument } from '@/lib/navigation/document-load';
import { openCaseWords, type PhotoCaseDetail, type SentPhotoCase } from '@/lib/photo-cases/case-page';
import { PHOTO_CASE_DELETE_FAILED, PHOTO_CASE_REFUSALS } from '@/lib/photo-cases/messages';
import { PHOTO_CASE_STAGE_DATE_WORDS } from '@/lib/photo-cases/stages';
import { requestDetailHref } from '@/lib/requests/types';
import { phoneHref, routeHref } from '@/lib/ui/contact-links';
import { PHONE_KIND } from '@/lib/ui/forgiving-input';
import { cn, formatGermanDate } from '@/lib/utils';
import { describeFailure } from '@werkflow/copy/action-messages';
import {
  CALL_CUSTOMER,
  caseBack,
  CLOSE_CASE,
  CONVERT_CASE,
  PHOTO_CHECK_NOTE,
  ROUTE_TO_CUSTOMER,
} from './case-frame';
import { CaseFailed } from './case-failed';
import { CasePhotos } from './case-photos';
import { DeletePhotoCaseDialog } from './delete-photo-case-dialog';
import { PHOTO_CASE_LIVE_TABLES } from './live-tables';
import { PhotoLinkDialog, usePhotoLinkDialog } from './photo-link-dialog';
import { useLastGoodData } from './use-last-good-data';

const lazyConvertDialog = lazyDialog(() =>
  import('@/components/anfragen/convert-request-dialog').then((mod) => mod.ConvertRequestDialog),
);
const lazyCloseDialog = lazyDialog(() =>
  import('@/components/anfragen/close-request-dialog').then((mod) => mod.CloseRequestDialog),
);

/** The case, the Anfrage it became with the customer and the work it names, what can keep it, and its photos. */
const LIVE_TABLES = [
  ...PHOTO_CASE_LIVE_TABLES,
  'client_contacts',
  'client_follow_ups',
  'client_requests',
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
  'profiles',
  'projects',
  'service_cases',
] as const;

type CaseDialog = 'convert' | 'close' | 'delete';
type CaseSections = Pick<RecordGroups, 'facts' | 'main'>;
type Section = NonNullable<RecordGroups['main']>[number];

const section = (
  id: string,
  title: string,
  content: ReactNode,
  more: { count?: number; note?: string } = {},
) => ({ id, title, ...more, state: { kind: 'ready', content } }) satisfies Section;

/** The number as a call link's target, if somebody can be reached at it. */
function callHref(phone: string | null): string | null {
  const { value, invalid } = PHONE_KIND.normalize(phone ?? '');
  return value && !invalid ? phoneHref(value) : null;
}

function quickActions(
  { sent, customerName, customerPhone }: PhotoCaseDetail,
  address: string | null,
): RecordAction[] {
  const call = callHref(sent ? sent.request.callerPhone : customerPhone);
  return [
    ...(call
      ? [
          {
            ...CALL_CUSTOMER,
            id: 'anrufen',
            href: call,
            accessibleName: `${customerName} anrufen`,
          },
        ]
      : []),
    ...(address
      ? [
          {
            ...ROUTE_TO_CUSTOMER,
            id: 'route',
            href: routeHref(address),
            accessibleName: `Route zu ${address} öffnen`,
          },
        ]
      : []),
  ];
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

/** Everything a customer wrote stands here as plain text. */
function sentSections({ request, deletionBlocker, ...sent }: SentPhotoCase): CaseSections {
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
      section(
        'anliegen',
        'Anliegen',
        <div className="grid gap-1 text-sm">
          <p className="font-semibold">{sent.topic}</p>
          {request.details ? (
            <p className="whitespace-pre-wrap wrap-anywhere">{request.details}</p>
          ) : (
            <p className="text-muted-foreground">Der Kunde hat nichts dazu geschrieben.</p>
          )}
        </div>,
      ),
      section(
        'fotos',
        'Fotos',
        <CasePhotos
          organizationId={request.organizationId}
          photos={sent.photos}
          missing={sent.missingMotifs}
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
  const remind = data.reminderDue && !data.linkExpired;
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
            onClick={onFurtherLink}
          >
            {remind ? 'Erinnern' : 'Neuer Link'}
          </Button>
        </div>,
      ),
    ],
  };
}

/** Under the header: a saved change on its way back, and a refresh that failed. */
function CaseFeedback({ settling, refreshFailed }: { settling: boolean; refreshFailed: boolean }) {
  const { refresh } = useRouterRefresh();
  return (
    <>
      <InlinePending active={settling} label="Anfrage wird gespeichert" className="mt-2" />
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

/** The conversion and the closing of the case's Anfrage as its own page has them, the deletion and a further link. */
function CaseDialogs({
  organizationId,
  data,
  open,
  onOpenChange,
  onSaved,
  link,
}: {
  organizationId: string;
  data: PhotoCaseDetail;
  open: CaseDialog | null;
  onOpenChange: (dialog: CaseDialog | null) => void;
  onSaved: () => void;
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
      {open === 'delete' && (
        <DeletePhotoCaseDialog
          organizationId={organizationId}
          photoCase={data}
          sent={sent}
          onClose={() => onOpenChange(null)}
          onDeleted={() => {
            // The page of a deleted case is not found, so it is left with a full load.
            loadDocument(`${caseBack.href}?geloescht=1`);
            return untilPageLeaves();
          }}
        />
      )}
      {link.step && link.step.kind !== 'form' && (
        <PhotoLinkDialog step={link.step} onClose={link.close} onRetry={link.issueFurther} />
      )}
    </>
  );
}

type CasePageProps = { organizationId: string; caseId: string };

/** One customer's case. `data` is null when the read failed; a failed refresh keeps the last one on screen. */
export function CaseContent({ data, ...props }: CasePageProps & { data: PhotoCaseDetail | null }) {
  const shown = useLastGoodData(`${props.organizationId}:${props.caseId}`, data);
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
  const { request, work } = sent;
  if (request.status !== 'offen' && request.status !== 'in_klaerung')
    return requestOutcome({
      request,
      attachedLink: request.status === 'hinzugefuegt' ? work : null,
      convertedLink: request.status === 'umgewandelt' ? work : null,
    });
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
  data,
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
  const waitForChange = useSettleOnChange(data);
  const { sent } = data;
  const disabled = settling || refreshFailed;
  const address = sent && (sent.siteAddress ?? sent.request.callerAddress);
  const next = sent && caseNextStep(sent, disabled, setOpen);
  return (
    <>
      <RecordPage
        variant="standard"
        back={caseBack}
        fallback="Kunde"
        state={{
          kind: 'ready',
          title: data.customerName,
          ...(sent && { badges: <RequestStatusBadge status={sent.request.status} /> }),
          customer: `${sent ? 'Abgeschickt am' : PHOTO_CASE_STAGE_DATE_WORDS[data.stage]} ${formatGermanDate(data.stageDate)}`,
          address,
          feedback: <CaseFeedback settling={settling} refreshFailed={refreshFailed} />,
          quick: quickActions(data, address),
          menu: data.deletable
            ? [
                {
                  id: 'loeschen',
                  label: 'Löschen',
                  icon: Trash2,
                  danger: true,
                  disabled,
                  onClick: () => setOpen('delete'),
                },
              ]
            : [],
          ...(next && { next }),
          ...(sent ? sentSections(sent) : openSections(data, disabled, () => void link.issueFurther(data))),
        }}
      />
      <CaseDialogs
        organizationId={organizationId}
        data={data}
        open={open}
        onOpenChange={setOpen}
        onSaved={() => void settle(waitForChange)}
        link={link}
      />
    </>
  );
}
