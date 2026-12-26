import {
  ArrowRightLeft,
  CircleHelp,
  Link2,
  Navigation,
  Pencil,
  Phone,
  RotateCcw,
  Wrench,
  XCircle,
} from 'lucide-react';

import type { RecordAction, RecordTools } from '@/components/shared/record-actions';
import type { RecordGroups } from '@/components/shared/record-groups';
import type { ClientRequest } from '@/lib/requests/types';
import { phoneHref, routeHref } from '@/lib/ui/contact-links';
import type { RequestDetailData } from './request-detail-content';
import { requestOutcome } from './request-outcome-notices';

/** The one dialog of the request that is open, if any. */
export type RequestDialog = 'service' | 'convert' | 'attach' | 'close' | 'edit' | 'match';

interface RequestHeaderActionsProps {
  data: RequestDetailData;
  /** The status the header shows while a toggle is still unconfirmed. */
  shownStatus: ClientRequest['status'];
  isEditable: boolean;
  /** A change is running, or the request on screen is outdated. */
  disabled: boolean;
  onOpen: (dialog: RequestDialog) => void;
  onStatusToggle: () => void;
  onReopen: () => void;
}

/** On the phone: call back whoever called, else the contact, and find the way to the site. */
function quickActions({ request, ...data }: RequestDetailData): RecordAction[] {
  const callable = (phone: string | null) => (phone && /\d/.test(phone) ? phone : null);
  const callerPhone = callable(request.callerPhone);
  const phone = callerPhone ?? callable(data.contactPhone);
  const person = (callerPhone ? request.callerName : data.contactLabel) ?? data.clientName ?? 'Kontakt';
  const address = data.siteAddress ?? request.callerAddress;
  return [
    ...(phone
      ? [
          {
            id: 'anrufen',
            label: 'Anrufen',
            icon: Phone,
            href: phoneHref(phone),
            accessibleName: `${person} anrufen`,
          },
        ]
      : []),
    ...(address
      ? [
          {
            id: 'route',
            label: 'Route',
            icon: Navigation,
            href: routeHref(address),
            accessibleName: `Route zu ${address} öffnen`,
          },
        ]
      : []),
  ];
}

/** The next step of an open request. A finished one says how it ended. */
function requestNextStep({
  data,
  isEditable,
  disabled,
  onOpen,
}: RequestHeaderActionsProps): Extract<RecordGroups, { kind: 'ready' }>['next'] {
  if (!isEditable) return requestOutcome(data);
  const { clientId, siteId } = data.request;
  const service = {
    id: 'servicefall',
    icon: Wrench,
    label: 'Als Servicefall übernehmen',
    onClick: () => onOpen('service'),
    disabled,
  };
  const attach = {
    id: 'hinzufuegen',
    icon: Link2,
    label: 'Zu Arbeit hinzufügen',
    onClick: () => onOpen('attach'),
    disabled,
  };
  return {
    title: 'Nächster Schritt: Arbeit planen',
    action: {
      id: 'umwandeln',
      label: 'Umwandeln',
      icon: ArrowRightLeft,
      onClick: () => onOpen('convert'),
      disabled,
    },
    // A Servicefall needs the site, attached work the customer.
    secondary: clientId ? (siteId ? [service, attach] : [attach]) : [],
  };
}

function headerTools({
  data: { request },
  shownStatus,
  isEditable,
  disabled,
  onOpen,
  onStatusToggle,
  onReopen,
}: RequestHeaderActionsProps): RecordTools {
  if (request.status === 'geschlossen')
    return {
      action: { id: 'oeffnen', label: 'Wieder öffnen', icon: RotateCcw, onClick: onReopen, disabled },
    };
  if (!isEditable) return {};
  const open = shownStatus === 'offen';
  return {
    action: {
      id: 'bearbeiten',
      label: 'Bearbeiten',
      icon: Pencil,
      onClick: () => onOpen('edit'),
      disabled,
    },
    menu: [
      {
        id: 'status',
        label: open ? 'In Klärung setzen' : 'Zurück auf Offen',
        icon: open ? CircleHelp : RotateCcw,
        onClick: onStatusToggle,
        disabled,
      },
      { id: 'schliessen', label: 'Schließen', icon: XCircle, onClick: () => onOpen('close'), disabled },
    ],
  };
}

/** The request's commands in the slots of its record page. */
export function requestActions(props: RequestHeaderActionsProps) {
  const next = requestNextStep(props);
  return { ...headerTools(props), ...(next && { next }), quick: quickActions(props.data) };
}
