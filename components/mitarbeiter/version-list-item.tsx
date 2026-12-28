'use client';

import { Ellipsis, Pencil, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatGermanDate } from '@/lib/utils';
import { ValidityPill } from './validity-pill';

export type VersionRowProps = {
  isCurrent: boolean;
  isScheduled: boolean;
  canEdit: boolean;
  onEdit: () => void;
  onDelete: () => void;
};

type VersionListItemProps = VersionRowProps & {
  subject: 'Kondition vom' | 'Wochenplan ab';
  version: { validFrom: string; note: string | null };
  title: string;
  details: string;
};

export function VersionListItem({
  subject,
  version,
  title,
  details,
  isCurrent,
  isScheduled,
  canEdit,
  onEdit,
  onDelete,
}: VersionListItemProps) {
  const date = formatGermanDate(version.validFrom);
  const name = `${subject} ${date}`;
  return (
    <li className="flex items-start gap-2.5 py-3 sm:gap-4">
      <p className="w-24 shrink-0 text-xs text-muted-foreground">
        Gültig ab <span className="block text-sm tabular-nums text-foreground">{date}</span>
      </p>
      <div className="flex min-w-0 flex-1 flex-col gap-1 sm:gap-4 md:flex-row">
        <div className="min-w-0 flex-1 wrap-anywhere">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold tabular-nums">{title}</span>
            <ValidityPill isCurrent={isCurrent} isScheduled={isScheduled} />
          </div>
          {details && <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">{details}</p>}
          {version.note && <p className="mt-1 text-xs text-muted-foreground">{version.note}</p>}
        </div>
        {canEdit && (
          <div className="flex shrink-0 max-md:-mx-4">
            <Button variant="ghost" size="icon" label={`${name} bearbeiten`} onClick={onEdit}>
              <Pencil className="size-4" />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" label={`Aktionen für ${name}`}>
                  <Ellipsis className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={onDelete}>
                  <Trash2 className="size-4" />
                  Löschen
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
    </li>
  );
}
