'use client';

import { ArrowRightLeft, CircleHelp, Link2, Pencil, RotateCcw, Wrench, XCircle } from 'lucide-react';

import type { ClientRequest } from '@/lib/requests/types';

interface RequestHeaderActionsProps {
  request: ClientRequest;
  /** The status the header shows while a toggle is still unconfirmed. */
  shownStatus: ClientRequest['status'];
  isEditable: boolean;
  isPending: boolean;
  onService: () => void;
  onConvert: () => void;
  onAttach: () => void;
  onEdit: () => void;
  onStatusToggle: () => void;
  onClose: () => void;
  onReopen: () => void;
}

export function requestActions({
  request,
  shownStatus,
  isEditable,
  isPending,
  onConvert,
  onService,
  onAttach,
  onEdit,
  onStatusToggle,
  onClose,
  onReopen,
}: RequestHeaderActionsProps) {
  if (request.status === 'geschlossen')
    return { action: { label: 'Wieder öffnen', icon: RotateCcw, onClick: onReopen, disabled: isPending } };
  if (!isEditable) return {};
  return {
    action: { label: 'Bearbeiten', icon: Pencil, onClick: onEdit, disabled: isPending },
    menu: [
      {
        label: shownStatus === 'offen' ? 'In Klärung setzen' : 'Zurück auf Offen',
        icon: shownStatus === 'offen' ? CircleHelp : RotateCcw,
        onClick: onStatusToggle,
        disabled: isPending,
      },
      { label: 'Schließen', icon: XCircle, onClick: onClose, disabled: isPending },
    ],
    next: {
      title: 'Arbeit planen',
      action: { label: 'Umwandeln', icon: ArrowRightLeft, onClick: onConvert, disabled: isPending },
      secondary: request.clientId
        ? [
            ...(request.siteId
              ? [
                  {
                    icon: Wrench,
                    label: 'Als Servicefall übernehmen',
                    onClick: onService,
                    disabled: isPending,
                  },
                ]
              : []),
            { icon: Link2, label: 'Zu Arbeit hinzufügen', onClick: onAttach, disabled: isPending },
          ]
        : [],
    },
  };
}
