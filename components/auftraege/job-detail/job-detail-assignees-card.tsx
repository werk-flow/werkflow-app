'use client';

import Link from 'next/link';
import { UserPlus, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';
import type { JobAssignmentWithProfile } from '@/lib/jobs/types';
import { lazyAssignJobDialog } from './job-detail-content-dialogs';
import { PersonAvatar, getSessionPersonName } from './job-detail-person';
import { jobSectionHeading } from '../shared/job-section-heading';
import { ListRow } from '@/components/ui/list-row';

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
    <section>
      {jobSectionHeading({
        title: 'Zugewiesene Mitarbeiter',
        count: assignments.length,
        children: isAdminOrManager && (
          <Button
            variant="ghost"
            size="sm"
            flushStart
            onClick={openAssignDialog}
            onPointerEnter={lazyAssignJobDialog.preload}
            onFocus={lazyAssignJobDialog.preload}
          >
            <UserPlus />
            Zuweisen
          </Button>
        ),
      })}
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
            <ListRow variant="record" key={a.userId} className="flex items-center gap-3">
              <PersonAvatar person={a} className="size-8" fallbackClassName="text-xs font-medium" />
              <div className="min-w-0 flex-1 wrap-anywhere">
                <Link
                  href={`/mitarbeiter/${a.userId}`}
                  className={cn('press-link text-sm font-semibold hover:underline', PRESS_FEEDBACK_CLASS)}
                >
                  {getSessionPersonName(a)}
                </Link>
                {a.email && <p className="text-xs text-muted-foreground">{a.email}</p>}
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
            </ListRow>
          ))}
        </div>
      )}
    </section>
  );
}
