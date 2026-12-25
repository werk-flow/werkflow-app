'use client';
import { MoreVertical, Pencil, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { CreateInvoiceButton } from '@/components/rechnungen/create-invoice-button';
import { DetailPageHeader } from '@/components/shared/detail-page-header';
import type { JobWithDetails } from '@/lib/jobs/types';
import { jobPriorityMark } from '@/components/auftraege/job-priority';
import { jobStatusPill } from '@/components/auftraege/job-status';
import { LiveDot } from '@/components/ui/live-dot';
import { StatusPill } from '@/components/ui/badge';
import { lazyDeleteJobDialog, lazyEditJobDialog } from './job-detail-content-dialogs';

type JobDetailHeaderProps = {
  liveJob: JobWithDetails;
  projectInfo: JobWithDetails['project'];
  displayTitle: string;
  isJobActive: boolean;
  isAdminOrManager: boolean;
  showEditDialog: boolean;
  handleEditDialogOpenChange: (open: boolean) => void;
  setShowDeleteDialog: (open: boolean) => void;
  kiPanel?: ReactNode;
};

export function JobDetailHeader({
  liveJob,
  projectInfo,
  displayTitle,
  isJobActive,
  isAdminOrManager,
  showEditDialog,
  handleEditDialogOpenChange,
  setShowDeleteDialog,
  kiPanel,
}: JobDetailHeaderProps) {
  const breadcrumbs = projectInfo?.projectNumber
    ? [
        { label: 'Aufträge', href: '/auftraege' },
        {
          label: projectInfo.projectNumber,
          href: `/auftraege/projekt/${encodeURIComponent(projectInfo.projectNumber)}`,
        },
        { label: liveJob.jobNumber ?? 'Auftrag' },
      ]
    : [{ label: 'Aufträge', href: '/auftraege' }, { label: liveJob.jobNumber ?? 'Auftrag' }];

  return (
    <DetailPageHeader
      breadcrumbs={breadcrumbs}
      title={
        <span className="inline-flex items-start gap-1 overflow-visible">
          <span className="line-clamp-2 break-words">{displayTitle}</span>
          {isJobActive && <LiveDot className="mx-1" />}
        </span>
      }
      badges={
        <>
          <StatusPill {...jobStatusPill(liveJob)} />
          {jobPriorityMark(liveJob.priority)}
        </>
      }
      actions={
        isAdminOrManager ? (
          <div className="flex items-center gap-2">
            {kiPanel}
            {liveJob.client && (
              <CreateInvoiceButton
                preset={{
                  client: { id: liveJob.client.id, name: liveJob.client.name },
                  work: { kind: 'job', id: liveJob.id },
                }}
              />
            )}
            <JobDetailActionsMenu
              showEditDialog={showEditDialog}
              handleEditDialogOpenChange={handleEditDialogOpenChange}
              setShowDeleteDialog={setShowDeleteDialog}
            />
          </div>
        ) : undefined
      }
    />
  );
}

/** Admin and Büro's edit and delete menu. Opening it starts the download of both dialogs. */
function JobDetailActionsMenu({
  showEditDialog,
  handleEditDialogOpenChange,
  setShowDeleteDialog,
}: Pick<JobDetailHeaderProps, 'showEditDialog' | 'handleEditDialogOpenChange' | 'setShowDeleteDialog'>) {
  // The trigger shows a spinner while the edit form downloads.
  const editWaiting = lazyEditJobDialog.useWaiting(showEditDialog);
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (!open) return;
        lazyEditJobDialog.preload();
        lazyDeleteJobDialog.preload();
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" label="Aktionen öffnen" pending={editWaiting}>
          <MoreVertical className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => handleEditDialogOpenChange(true)}>
          <Pencil className="mr-2 size-4" />
          Bearbeiten
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-destructive focus:text-destructive"
          onClick={() => setShowDeleteDialog(true)}
        >
          <Trash2 className="mr-2 size-4" />
          Auftrag löschen
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
