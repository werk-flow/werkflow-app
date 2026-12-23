'use client';

import type { ReactNode } from 'react';
import { Check, Download } from 'lucide-react';

import {
  OWN_PERSONNEL_ROW_CLASS,
  OWN_PERSONNEL_ROW_LINE_CLASS,
} from '@/components/loading-states/personnel-own-actions-skeleton';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { ListRow } from '@/components/ui/list-row';
import type { OwnPersonnelActions } from '@/lib/personnel/lifecycle-actions';
import { isSelfConfirmableRequirement, REQUIREMENT_STATE_LABELS } from '@/lib/personnel/lifecycle';

/**
 * One own requirement or document: the whole name, what it belongs to, its controls, and the error of
 * its last action. A long name wraps, because nothing else shows it in full.
 */
function OwnRow({
  title,
  detail,
  error,
  children,
}: {
  title: string;
  detail: string;
  error: string | undefined;
  children: ReactNode;
}) {
  return (
    <ListRow asChild variant="plain" className={OWN_PERSONNEL_ROW_CLASS}>
      <li>
        <div className={OWN_PERSONNEL_ROW_LINE_CLASS}>
          <div className="min-w-0 wrap-anywhere">
            <p className="text-sm font-semibold">{title}</p>
            <p className="text-xs text-muted-foreground">{detail}</p>
          </div>
          {children}
        </div>
        <ErrorText className="mt-2">{error}</ErrorText>
      </li>
    </ListRow>
  );
}

type PersonnelOwnRequirementListProps = {
  requirements: OwnPersonnelActions['requirements'];
  isBusy: (id: string) => boolean;
  errorOf: (id: string) => string | undefined;
  onAcknowledge: (requirementId: string, requirementVersion: number) => Promise<void>;
};

export function PersonnelOwnRequirementList({
  requirements,
  isBusy,
  errorOf,
  onAcknowledge,
}: PersonnelOwnRequirementListProps) {
  return (
    <ul className="divide-y">
      {requirements.map((requirement) => (
        <OwnRow
          key={requirement.id}
          title={requirement.title}
          detail={
            requirement.blockerReason ??
            requirement.description ??
            (requirement.isRequired ? 'Erforderlich' : 'Optional')
          }
          error={errorOf(requirement.id)}
        >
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
        </OwnRow>
      ))}
    </ul>
  );
}

type PersonnelOwnDocumentListProps = {
  documents: OwnPersonnelActions['documents'];
  isBusy: (id: string) => boolean;
  errorOf: (id: string) => string | undefined;
  onDownload: (rowId: string, documentId: string) => Promise<void>;
  onAcknowledge: (personnelDocumentId: string, version: number) => Promise<void>;
};

export function PersonnelOwnDocumentList({
  documents,
  isBusy,
  errorOf,
  onDownload,
  onAcknowledge,
}: PersonnelOwnDocumentListProps) {
  return (
    <ul className="divide-y">
      {documents.map((document) => (
        <OwnRow
          key={document.id}
          title={document.displayName}
          detail={`${document.documentType} · Version ${document.currentVersionNumber}`}
          error={errorOf(document.id)}
        >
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
        </OwnRow>
      ))}
    </ul>
  );
}
