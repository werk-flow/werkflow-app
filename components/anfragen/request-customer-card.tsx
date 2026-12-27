import Link from 'next/link';
import { Mail, MapPin, Phone, UserPlus, UserRound, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import type { RecordGroups } from '@/components/shared/record-groups';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import {
  CALLER_MATCH_FIELD_LABELS,
  type CallerMatch,
  type CallerMatchList,
  type ClientRequest,
} from '@/lib/requests/types';
import { phoneHref } from '@/lib/ui/contact-links';
import { cn } from '@/lib/utils';
import type { RequestDetailData } from './request-detail-content';

type FactSections = NonNullable<RecordGroups['facts']>;

interface CustomerActions {
  isEditable: boolean;
  isPending: boolean;
  /** A change is running, or the request on screen is outdated. */
  disabled: boolean;
  /** The first press found matches; the next press creates the customer anyway. */
  promoteArmed: boolean;
  customerActionError: string | null;
  onMatch: () => void;
  onAssignMatch: (match: CallerMatch) => void;
  onPromote: () => void;
}

type MatchActions = Pick<CustomerActions, 'isEditable' | 'disabled' | 'onAssignMatch'>;

/** One fact behind its sign. `name` says for a screen reader what the sign shows. */
function FactLine({ icon: Icon, name, children }: { icon: LucideIcon; name: string; children: ReactNode }) {
  return (
    <p className="mt-1 flex items-start gap-2 text-action">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 wrap-anywhere">
        <span className="sr-only">{name}: </span>
        {children}
      </span>
    </p>
  );
}

function PhoneLine({ phone }: { phone: string }) {
  return (
    <FactLine icon={Phone} name="Telefon">
      <a
        href={phoneHref(phone)}
        className={cn(
          'rounded-sm font-medium tabular-nums text-primary-text underline-offset-4 hover:underline focus-control',
          PRESS_FEEDBACK_CLASS,
        )}
      >
        {phone}
      </a>
    </FactLine>
  );
}

/** What the call captured, as it was written down. */
function CallerLines({ request }: { request: ClientRequest }) {
  return (
    <>
      {request.callerPhone && <PhoneLine phone={request.callerPhone} />}
      {request.callerEmail && (
        <FactLine icon={Mail} name="E-Mail">
          {request.callerEmail}
        </FactLine>
      )}
      {request.callerAddress && (
        <FactLine icon={MapPin} name="Adresse">
          {request.callerAddress}
        </FactLine>
      )}
    </>
  );
}

function MatchedCustomer({ data }: { data: RequestDetailData }) {
  return (
    <>
      <Link
        href={`/kunden/${data.request.clientId}`}
        className={cn(
          'rounded-sm text-base font-semibold wrap-anywhere text-foreground underline-offset-4 hover:underline focus-control',
          PRESS_FEEDBACK_CLASS,
        )}
      >
        {data.clientName}
      </Link>
      {data.contactLabel && (
        <FactLine icon={UserRound} name="Ansprechpartner">
          {data.contactLabel}
        </FactLine>
      )}
      {data.contactLabel && data.contactPhone && <PhoneLine phone={data.contactPhone} />}
    </>
  );
}

/** The captured caller with the ways to a customer. */
function UnmatchedCaller({
  request,
  isEditable,
  isPending,
  disabled,
  promoteArmed,
  customerActionError,
  onMatch,
  onPromote,
}: Omit<CustomerActions, 'onAssignMatch'> & { request: ClientRequest }) {
  return (
    <>
      <p className="text-base font-semibold wrap-anywhere">
        {request.callerName || 'Unbekannte/r Anrufer/in'}
      </p>
      <CallerLines request={request} />
      <p className="mt-2 text-xs text-muted-foreground">Noch keinem Kunden zugeordnet.</p>
      {isEditable && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={onMatch} disabled={disabled}>
            Vorhandenem Kunden zuordnen
          </Button>
          <Button
            type="button"
            pending={isPending}
            size="sm"
            variant="outline"
            onClick={onPromote}
            disabled={disabled}
          >
            <UserPlus aria-hidden />
            {promoteArmed ? 'Trotzdem neu anlegen' : 'Als neuen Kunden anlegen'}
          </Button>
        </div>
      )}
      {promoteArmed && !customerActionError && (
        <p className="mt-2 text-xs text-muted-foreground">
          Es gibt schon passende Kunden. Drück noch einmal, um trotzdem einen neuen Kunden anzulegen.
        </p>
      )}
      <ErrorText className="mt-2">{customerActionError}</ErrorText>
    </>
  );
}

/** The customers the caller may already be, each with its one-press assignment. */
function CallerMatches({
  matches: { matches, moreMatches },
  isEditable,
  disabled,
  onAssignMatch,
}: MatchActions & { matches: CallerMatchList }) {
  return (
    <>
      <ul className="divide-y">
        {matches.map((match) => (
          <li key={match.clientId} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0 wrap-anywhere">
              <p className="text-action font-semibold">{match.clientName}</p>
              <p className="text-xs text-muted-foreground">
                Gleich: {match.matchedOn.map((field) => CALLER_MATCH_FIELD_LABELS[field]).join(', ')}
              </p>
            </div>
            {isEditable && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onAssignMatch(match)}
                disabled={disabled}
                aria-label={`${match.clientName} zuordnen`}
              >
                Zuordnen
              </Button>
            )}
          </li>
        ))}
      </ul>
      {moreMatches && (
        <p className="mt-2 text-xs text-muted-foreground">
          Es passen noch weitere Kunden. Such sie über „Vorhandenem Kunden zuordnen“.
        </p>
      )}
    </>
  );
}

function fact(id: string, title: string, content: ReactNode): FactSections[number] {
  return { id, title, state: { kind: 'ready', content } };
}

/** Whether the customers the caller may already be were found, and which. */
function matchSections(matches: CallerMatchList | null, actions: MatchActions): FactSections {
  if (matches === null)
    return [
      {
        id: 'treffer',
        state: {
          kind: 'failed',
          message: 'Prüfung auf vorhandene Kunden fehlgeschlagen',
          detail: 'Ob die Anruferin oder der Anrufer schon Kunde ist, konnte nicht geprüft werden.',
        },
      },
    ];
  if (matches.matches.length === 0) return [];
  return [fact('treffer', 'Vielleicht schon Kunde', <CallerMatches matches={matches} {...actions} />)];
}

/** Who the request is for and where: the matched customer, or the captured caller and the ways to a customer. */
export function requestCustomerFacts(
  data: RequestDetailData,
  { onAssignMatch, ...actions }: CustomerActions,
): FactSections {
  const { request } = data;
  if (!request.clientId || !data.clientName)
    return [
      fact('kunde', 'Kunde', <UnmatchedCaller request={request} {...actions} />),
      ...matchSections(data.callerMatches, {
        isEditable: actions.isEditable,
        disabled: actions.disabled,
        onAssignMatch,
      }),
    ];
  const captured = request.callerName || request.callerPhone || request.callerEmail || request.callerAddress;
  return [
    fact('kunde', 'Kunde', <MatchedCustomer data={data} />),
    ...(data.siteLabel
      ? [
          fact(
            'einsatzort',
            'Einsatzort',
            <FactLine icon={MapPin} name="Adresse">
              {data.siteLabel}
            </FactLine>,
          ),
        ]
      : []),
    ...(captured
      ? [
          fact(
            'anrufer',
            'Erfasste Anruferdaten',
            <>
              {request.callerName && <p className="text-action wrap-anywhere">{request.callerName}</p>}
              <CallerLines request={request} />
            </>,
          ),
        ]
      : []),
  ];
}
