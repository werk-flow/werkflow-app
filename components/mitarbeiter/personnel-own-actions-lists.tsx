'use client';

import { Check, Download } from 'lucide-react';

import { OWN_PERSONNEL_ROW_CLASS } from '@/components/loading-states/personnel-own-actions-skeleton';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ListRow } from '@/components/ui/list-row';
import type { OwnPersonnelActions } from '@/lib/personnel/lifecycle-actions';
import { isSelfConfirmableRequirement, REQUIREMENT_STATE_LABELS } from '@/lib/personnel/lifecycle';

/** The whole name and what it belongs to. A long one wraps, because nothing else shows it in full. */
function OwnRowText({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="min-w-0 wrap-anywhere">
      <p className="text-sm font-semibold">{title}</p>
      <p className="text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

type PersonnelOwnRequirementListProps = {
  requirements: OwnPersonnelActions['requirements'];
  isBusy: (id: string) => boolean;
  onAcknowledge: (requirementId: string, requirementVersion: number) => Promise<void>;
};

export function PersonnelOwnRequirementList({
  requirements,
  isBusy,
  onAcknowledge,
}: PersonnelOwnRequirementListProps) {
  return (
    <ul className="divide-y">
      {requirements.map((requirement) => (
        <ListRow key={requirement.id} asChild variant="plain" className={OWN_PERSONNEL_ROW_CLASS}>
          <li>
            <OwnRowText
              title={requirement.title}
              detail={
                requirement.blockerReason ??
                requirement.description ??
                (requirement.isRequired ? 'Erforderlich' : 'Optional')
              }
            />
            <div className="flex shrink-0 items-center justify-between gap-2">
              <StatusPill domain="requirement" state={requirement.state}>
                {REQUIREMENT_STATE_LABELS[requirement.state]}
              </StatusPill>
              {isSelfConfirmableRequirement(requirement.requirementType) &&
              (requirement.state === 'missing' || requirement.state === 'pending') ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void onAcknowledge(requirement.id, requirement.version)}
                  pending={isBusy(requirement.id)}
                >
                  <Check className="size-4" /> Bestätigen
                </Button>
              ) : null}
            </div>
          </li>
        </ListRow>
      ))}
    </ul>
  );
}

type PersonnelOwnDocumentListProps = {
  documents: OwnPersonnelActions['documents'];
  isBusy: (id: string) => boolean;
  onDownload: (rowId: string, documentId: string) => Promise<void>;
  onAcknowledge: (personnelDocumentId: string, version: number) => Promise<void>;
};

export function PersonnelOwnDocumentList({
  documents,
  isBusy,
  onDownload,
  onAcknowledge,
}: PersonnelOwnDocumentListProps) {
  return (
    <ul className="divide-y">
      {documents.map((document) => (
        <ListRow key={document.id} asChild variant="plain" className={OWN_PERSONNEL_ROW_CLASS}>
          <li>
            <OwnRowText
              title={document.displayName}
              detail={`${document.documentType} · Version ${document.currentVersionNumber}`}
            />
            <div className="flex shrink-0 items-center justify-end gap-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void onDownload(document.id, document.documentId)}
                pending={isBusy(document.id)}
              >
                <Download className="size-4" /> Öffnen
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void onAcknowledge(document.id, document.currentVersionNumber)}
                pending={isBusy(document.id)}
              >
                <Check className="size-4" /> Erhalt bestätigen
              </Button>
            </div>
          </li>
        </ListRow>
      ))}
    </ul>
  );
}
