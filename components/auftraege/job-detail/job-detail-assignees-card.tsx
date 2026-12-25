'use client';

import Link from 'next/link';
import { Users, UserPlus, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';
import type { JobAssignmentWithProfile } from '@/lib/jobs/types';
import { lazyAssignJobDialog } from './job-detail-content-dialogs';
import { PersonAvatar, getSessionPersonName } from './job-detail-person';
import { SectionTitle } from '@/components/shared/section-title';

type JobDetailAssigneesCardProps = {
  assignments: JobAssignmentWithProfile[];
  isAdminOrManager: boolean;
  openAssignDialog: () => void;
  isUnassigning: (userId: string) => boolean;
  handleUnassign: (userId: string) => Promise<void>;
};

export function JobDetailAssigneesCard({
  assignments,
  isAdminOrManager,
  openAssignDialog,
  isUnassigning,
  handleUnassign,
}: JobDetailAssigneesCardProps) {
  return (
    <div className="rounded-lg border bg-card p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between">
        <SectionTitle icon={<Users className="size-4" />}>Zugewiesene Mitarbeiter</SectionTitle>
        {isAdminOrManager && (
          <Button
            variant="ghost"
            size="sm"
            className="gap-1 text-xs"
            onClick={openAssignDialog}
            onPointerEnter={lazyAssignJobDialog.preload}
            onFocus={lazyAssignJobDialog.preload}
          >
            <UserPlus className="size-3" />
            Zuweisen
          </Button>
        )}
      </div>
      {assignments.length === 0 ? (
        <EmptyState
          size="compact"
          title="Keine Mitarbeiter zugewiesen."
          reason="Niemand ist für diesen Auftrag eingeteilt."
          nextStep={isAdminOrManager ? 'Teile Leute über „Zuweisen“ ein.' : 'Das Büro teilt die Leute ein.'}
        />
      ) : (
        <div className="divide-y">
          {assignments.map((a) => (
            <div key={a.userId} className="flex items-center gap-3 py-2">
              <PersonAvatar person={a} className="size-8" fallbackClassName="text-xs font-medium" />
              <div className="min-w-0 flex-1 break-words">
                <Link
                  href={`/mitarbeiter/${a.userId}`}
                  className={cn('text-sm font-medium hover:underline', PRESS_FEEDBACK_CLASS)}
                >
                  {getSessionPersonName(a)}
                </Link>
                {a.email && <p className="truncate text-xs text-muted-foreground">{a.email}</p>}
              </div>
              {isAdminOrManager && (
                <>
                  <InlinePending active={isUnassigning(a.userId)} label="Zuweisung wird entfernt" />
                  <Button
                    variant="ghost"
                    size="icon"
                    label={`Zuweisung für ${getSessionPersonName(a)} entfernen`}
                    className="shrink-0"
                    onClick={() => handleUnassign(a.userId)}
                    disabled={isUnassigning(a.userId)}
                  >
                    <X className="size-3" />
                  </Button>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
