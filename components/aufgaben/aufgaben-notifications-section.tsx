'use client';

import Link from 'next/link';

import { Check, CheckCheck } from 'lucide-react';

import { useMediaQuery } from '@/hooks/use-media-query';
import { Button } from '@/components/ui/button';
import { Section } from '@/components/shared/section';
import { KindIcon } from '@/components/ui/kind-icon';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import type { AttentionNotification } from '@/lib/attention/types';
import type { useBusyIds } from '@/hooks/use-busy-id';
import { formatSicknessRange } from '@/lib/sickness/types';
import { unconfirmedMarker } from '@/lib/ui/unconfirmed';
import { ALL_NOTIFICATIONS_ID } from './use-aufgaben-overview';
import { formatBerlinDateTime, formatGermanDate, formatGermanDateRange } from '@/lib/utils';

const VACATION_DECISION_STATUS_TEXT: Record<'approved' | 'rejected' | 'cancelled', string> = {
  approved: 'genehmigt',
  rejected: 'abgelehnt',
  cancelled: 'storniert',
};

// Neutral, minimal notification copy (privacy matrix: dates only, no type).
function sicknessNotificationText(
  notification: Extract<AttentionNotification, { sourceType: 'sickness_report' }>,
): string {
  const range = formatSicknessRange(notification);
  const portion = notification.dayPortion === 'half_day' ? ' (halbtags)' : '';
  if (notification.isOwn) {
    return notification.status === 'cancelled'
      ? `Deine Krankmeldung vom ${range}${portion} wurde storniert.`
      : `Für dich wurde eine Krankmeldung erfasst: ${range}${portion}.`;
  }
  return notification.status === 'cancelled'
    ? `Krankmeldung storniert: ${notification.personName}, ${range}${portion}.`
    : `Krankmeldung: ${notification.personName}, ${range}${portion}.`;
}

function certificationNotificationText(
  notification: Extract<AttentionNotification, { sourceType: 'employee_certification_expiry' }>,
): string {
  const phaseText = notification.phase === 'expired' ? 'ist abgelaufen' : 'läuft bald ab';
  return `${notification.capabilityName} von ${notification.personName} ${phaseText} (gültig bis ${formatGermanDate(notification.validUntil)}).`;
}

type AufgabenBusyIds = Pick<ReturnType<typeof useBusyIds>, 'isBusy' | 'anyBusy'>;

type AufgabenNotificationsSectionProps = {
  preview: boolean;
  notifications: AttentionNotification[];
  busy: AufgabenBusyIds;
  isMarkingAllRead: boolean;
  handleMarkRead: (notification: AttentionNotification) => Promise<void>;
  handleMarkAllRead: () => Promise<void>;
};

export function AufgabenNotificationsSection({
  preview,
  notifications,
  busy,
  isMarkingAllRead,
  handleMarkRead,
  handleMarkAllRead,
}: AufgabenNotificationsSectionProps) {
  const wide = useMediaQuery('(min-width: 48rem)');
  const unreadCount = notifications.filter((notification) => notification.unread).length;

  const action =
    unreadCount > 1 || isMarkingAllRead
      ? {
          icon: CheckCheck,
          label: 'Alle als gelesen markieren',
          outline: true as const,
          pending: isMarkingAllRead,
          disabled: busy.anyBusy,
          onClick: () => void handleMarkAllRead(),
        }
      : null;
  const sideColumn = useMediaQuery('(min-width: 96rem)') && preview;
  const content = (
    <>
      {sideColumn && action && (
        <div className="mb-2 flex justify-end">
          <Button
            size="sm"
            variant="outline"
            pending={action.pending}
            disabled={action.disabled}
            onClick={action.onClick}
          >
            <action.icon aria-hidden />
            {action.label}
          </Button>
        </div>
      )}
      {notifications.length === 0 ? (
        <EmptyState
          size="compact"
          title="Keine Benachrichtigungen."
          reason="Es gibt nichts Neues für dich; neue Benachrichtigungen erscheinen hier sofort."
          done
        />
      ) : (
        <div className="divide-y">
          {notifications.map((notification) => (
            <AufgabenNotificationRow
              key={`${notification.sourceType}:${notification.sourceId}`}
              notification={notification}
              busy={busy}
              wide={wide}
              handleMarkRead={handleMarkRead}
            />
          ))}
        </div>
      )}
    </>
  );
  const state = { kind: 'ready' as const, content };
  return (
    <Section
      title="Benachrichtigungen"
      count={unreadCount}
      state={state}
      {...(!sideColumn && action && { action })}
    />
  );
}

const NOTIFICATION_KIND = {
  vacation_decision: 'vacation',
  sickness_report: 'sickness',
  employee_certification_expiry: 'organization',
} as const;

type NotificationRowProps = Pick<AufgabenNotificationsSectionProps, 'busy' | 'handleMarkRead'> & {
  notification: AttentionNotification;
  wide: boolean;
};

function AufgabenNotificationRow({ notification, busy, handleMarkRead, wide }: NotificationRowProps) {
  const qualification = notification.sourceType === 'employee_certification_expiry' && (
    <Link
      href={`/mitarbeiter/${notification.employeeRecordId}`}
      className="inline-flex min-h-11 items-center text-xs text-primary-text hover:underline md:min-h-0"
    >
      Qualifikation ansehen
    </Link>
  );
  const isMarkingRead = busy.isBusy(notification.sourceId);
  const range =
    notification.sourceType === 'sickness_report'
      ? formatSicknessRange(notification)
      : notification.sourceType === 'employee_certification_expiry'
        ? formatGermanDate(notification.validUntil)
        : formatGermanDateRange(notification.startDate, notification.endDate);
  return (
    <div
      className="flex items-start gap-2 py-2"
      data-notification-source={notification.sourceId}
      data-unread={notification.unread ? 'true' : 'false'}
      {...unconfirmedMarker(isMarkingRead || busy.isBusy(ALL_NOTIFICATIONS_ID))}
    >
      <KindIcon kind={NOTIFICATION_KIND[notification.sourceType]} />
      <span
        className={
          notification.unread ? 'mt-1.5 size-2 shrink-0 rounded-full bg-muted-foreground' : 'size-2 shrink-0'
        }
        aria-hidden="true"
      />
      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-2">
        <div className="min-w-0 basis-full md:flex-1">
          <p className={`text-action wrap-anywhere ${notification.unread ? 'font-medium' : ''}`}>
            {notification.sourceType === 'sickness_report'
              ? sicknessNotificationText(notification)
              : notification.sourceType === 'employee_certification_expiry'
                ? certificationNotificationText(notification)
                : `Urlaub vom ${range}${
                    notification.dayPortion === 'half_day' ? ' (halbtags)' : ''
                  } wurde ${VACATION_DECISION_STATUS_TEXT[notification.status]}.`}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {formatBerlinDateTime(notification.occurredAt)}
          </p>
          {notification.sourceType === 'vacation_decision' && notification.comment && (
            <p className="mt-0.5 text-xs text-muted-foreground wrap-anywhere">
              Grund: {notification.comment}
            </p>
          )}
          {wide && qualification}
        </div>
        {!wide && qualification}
        {(notification.unread || isMarkingRead) && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto gap-1.5 text-muted-foreground"
            onClick={() => void handleMarkRead(notification)}
            disabled={isMarkingRead || busy.isBusy(ALL_NOTIFICATIONS_ID)}
            data-pending={isMarkingRead ? 'true' : 'false'}
            aria-label={`Benachrichtigung vom ${range} als gelesen markieren`}
          >
            {isMarkingRead ? (
              <InlinePending active label="Wird als gelesen markiert" />
            ) : (
              <Check className="size-3.5" />
            )}
            Gelesen
          </Button>
        )}
      </div>
    </div>
  );
}
