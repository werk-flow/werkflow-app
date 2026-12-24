'use client';

import { Download, FileLock2, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';

import { LifecycleHeading, LifecycleRow, LifecycleRowActions } from './personnel-lifecycle-overview';
import type { PersonnelLifecycleDocuments } from './use-personnel-lifecycle-documents';
import type { PersonnelLifecycleController } from './use-personnel-lifecycle-view';

type PersonnelLifecycleDocumentsListProps = {
  lifecycle: PersonnelLifecycleController;
  documents: PersonnelLifecycleDocuments;
  canManage: boolean;
};

export function PersonnelLifecycleDocumentsList({
  lifecycle,
  documents,
  canManage,
}: PersonnelLifecycleDocumentsListProps) {
  const { data, mutationDisabled, rowBusy, setError, setFieldErrors } = lifecycle;
  const { setUploadOpen, downloadDocument, toggleRelease } = documents;

  return (
    <div>
      <LifecycleHeading
        as="h3"
        icon={<FileLock2 className="size-4 shrink-0" />}
        title="Geschützte Personalunterlagen"
        note="Getrennt von „Dokumente & Bilder“ und an den Personalstammsatz gebunden."
      >
        {canManage ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={mutationDisabled}
            onClick={() => {
              setError(null);
              setFieldErrors({});
              setUploadOpen(true);
            }}
          >
            <Plus className="size-4" /> Datei
          </Button>
        ) : null}
      </LifecycleHeading>
      {data.documents.length === 0 ? (
        <EmptyState
          size="compact"
          title="Keine geschützten Personalunterlagen vorhanden."
          reason="Zu dieser Person ist noch keine Unterlage abgelegt."
          nextStep={canManage ? 'Lade eine über „Datei“ hoch.' : 'Unterlagen legt das Büro ab.'}
        />
      ) : (
        <ul className="divide-y">
          {data.documents.map((document) => (
            <LifecycleRow
              key={document.id}
              title={document.displayName}
              details={`${document.documentType} · ${document.releasedToEmployee ? 'für Person freigegeben' : 'nicht freigegeben'}`}
            >
              <LifecycleRowActions>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void downloadDocument(document)}
                  disabled={rowBusy.isBusy(document.id)}
                >
                  <Download className="size-4" /> Öffnen
                </Button>
                {canManage ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void toggleRelease(document)}
                    disabled={mutationDisabled || rowBusy.isBusy(document.id) || !data.userId}
                  >
                    {document.releasedToEmployee ? 'Freigabe entziehen' : 'Freigeben'}
                  </Button>
                ) : null}
                <InlinePending active={rowBusy.isBusy(document.id)} label="Dokument wird aktualisiert" />
              </LifecycleRowActions>
            </LifecycleRow>
          ))}
        </ul>
      )}
    </div>
  );
}
