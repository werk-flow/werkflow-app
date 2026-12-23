'use client';

import { useState } from 'react';

import {
  OWN_PERSONNEL_ACTIONS_TITLE,
  OwnPersonnelActionsIntro,
  PersonnelOwnActionsSkeleton,
} from '@/components/loading-states/personnel-own-actions-skeleton';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { Section } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { useBanner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { FileInput } from '@/components/ui/file-input';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useLiveView, type LiveViewResult, type LiveViewState } from '@/hooks/use-live-view';
import { useServerAction } from '@/hooks/use-server-action';
import { readInBackground } from '@/lib/data/background-read-client';
import { uploadPersonnelDocumentDirect } from '@/lib/documents/upload-client';
import { getPersonnelDocumentSignedUrl } from '@/lib/personnel/document-download-actions';
import {
  acknowledgePersonnelDocument,
  acknowledgePersonnelRequirement,
  type OwnPersonnelActions,
} from '@/lib/personnel/lifecycle-actions';
import { PersonnelOwnDocumentList, PersonnelOwnRequirementList } from './personnel-own-actions-lists';
import { describeFailure } from '@werkflow/copy/action-messages';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

type EvidenceFieldErrors = { file?: string | undefined; type?: string | undefined };

function PersonnelEvidenceUploadDialog({
  open,
  isPending,
  onOpenChange,
  fieldErrors,
  fileName,
  documentType,
  onFileChange,
  onDocumentTypeChange,
  error,
  onSubmit,
}: {
  open: boolean;
  isPending: boolean;
  onOpenChange: (open: boolean) => void;
  fieldErrors: EvidenceFieldErrors;
  fileName: string | null;
  documentType: string;
  onFileChange: (file: File | null) => void;
  onDocumentTypeChange: (documentType: string) => void;
  error: string | null;
  onSubmit: () => Promise<void>;
}) {
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Gesundheitsnachweis hochladen"
      description="Die Datei wird geschützt gespeichert. Andere Beschäftigte und Büro-Nutzer sehen sie nicht."
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          onSubmit: () => void onSubmit(),
          submit: { label: 'Hochladen', pending: isPending },
          error,
          sections: [
            {
              fields: (
                <>
                  <Field
                    density="form"
                    label="Datei"
                    htmlFor="own-evidence-file"
                    required
                    error={fieldErrors.file}
                  >
                    <FileInput buttonLabel="Nachweis auswählen" fileName={fileName} onSelect={onFileChange} />
                  </Field>
                  <Field
                    density="form"
                    label="Dokumentart"
                    htmlFor="own-evidence-type"
                    required
                    description="Keine Diagnose oder medizinischen Details in WerkFlow erfassen."
                    error={fieldErrors.type}
                  >
                    <Input
                      value={documentType}
                      onChange={(event) => onDocumentTypeChange(event.target.value)}
                    />
                  </Field>
                </>
              ),
            },
          ],
        },
      }}
    />
  );
}

function useOwnPersonnelActionsView() {
  return useLiveView<OwnPersonnelActions>({
    tables: [
      'personnel_documents',
      'personnel_document_releases',
      'personnel_onboarding_plans',
      'personnel_onboarding_requirements',
    ],
    read: async ({ signal }): Promise<LiveViewResult<OwnPersonnelActions>> => {
      const result = await readInBackground('own-personnel-actions', {}, signal);
      return result.success ? { ok: true, data: result.data } : { ok: false };
    },
  });
}

/** What every own action reports through: the view it refreshes, the row spinner, the banner and the error. */
type OwnPersonnelActionsContext = {
  view: LiveViewState<OwnPersonnelActions>;
  runBusy: ReturnType<typeof useBusyIds>['run'];
  showBanner: ReturnType<typeof useBanner>['showBanner'];
  setError: (error: string | null) => void;
};

async function acknowledgeOwnRequirement(
  { view, runBusy, showBanner, setError }: OwnPersonnelActionsContext,
  requirementId: string,
  requirementVersion: number,
): Promise<void> {
  setError(null);
  await runBusy(requirementId, async () => {
    try {
      const result = await acknowledgePersonnelRequirement({
        requirementId,
        requirementVersion,
        statement: 'Von mir als erledigt bestätigt.',
        operationId: crypto.randomUUID(),
      });
      if (!result.success)
        setError(
          describeFailure(
            result.error,
            { stale_version: 'Die Aufgabe wurde inzwischen geändert.' },
            'Die Bestätigung konnte nicht gespeichert werden.',
          ),
        );
      else showBanner({ variant: 'success', message: 'Die Bestätigung wurde gespeichert.' });
      await view.refresh();
    } catch {
      setError('Die Bestätigung konnte nicht gespeichert werden.');
    }
  });
}

async function openOwnPersonnelDocument(
  { runBusy, setError }: OwnPersonnelActionsContext,
  rowId: string,
  documentId: string,
): Promise<void> {
  await runBusy(rowId, async () => {
    try {
      const result = await getPersonnelDocumentSignedUrl(documentId);
      if (!result.success) {
        setError('Das Dokument konnte nicht geöffnet werden.');
        return;
      }
      window.location.assign(result.data.signedUrl);
    } catch {
      setError('Das Dokument konnte nicht geöffnet werden.');
    }
  });
}

async function acknowledgeOwnDocument(
  { view, runBusy, showBanner, setError }: OwnPersonnelActionsContext,
  personnelDocumentId: string,
  version: number,
): Promise<void> {
  setError(null);
  await runBusy(personnelDocumentId, async () => {
    try {
      const result = await acknowledgePersonnelDocument({
        personnelDocumentId,
        documentVersionNumber: version,
        statement: 'Erhalt dieser Dokumentversion bestätigt.',
        operationId: crypto.randomUUID(),
      });
      if (!result.success) {
        setError('Die Empfangsbestätigung konnte nicht gespeichert werden.');
      } else {
        showBanner({ variant: 'success', message: 'Der Erhalt der Dokumentversion wurde bestätigt.' });
        await view.refresh();
      }
    } catch {
      setError('Die Empfangsbestätigung konnte nicht gespeichert werden.');
    }
  });
}

/** The evidence dialog's fields and its save, as the section renders them. */
type OwnEvidenceUpload = {
  file: File | null;
  documentType: string;
  setFieldErrors: (fieldErrors: EvidenceFieldErrors) => void;
  run: (task: () => Promise<void>) => Promise<void>;
  setUploadOpen: (open: boolean) => void;
  setFile: (file: File | null) => void;
};

async function uploadOwnEvidence(
  { view, showBanner, setError }: OwnPersonnelActionsContext,
  { file, documentType, setFieldErrors, run, setUploadOpen, setFile }: OwnEvidenceUpload,
): Promise<void> {
  setError(null);
  const fileError = file ? undefined : 'Bitte wähle eine Datei aus.';
  const typeError = documentType.trim().length < 2 ? 'Bitte gib die Dokumentart an.' : undefined;
  setFieldErrors({ file: fileError, type: typeError });
  const evidenceErrors = { 'own-evidence-file': fileError, 'own-evidence-type': typeError };
  if (focusFirstInvalidField(evidenceErrors) || !file) return;
  const employeeRecordId = view.data?.employeeRecordId;
  if (!employeeRecordId) return;
  await run(async () => {
    const result = await uploadPersonnelDocumentDirect({
      employeeRecordId,
      file,
      documentType,
      accessClass: 'health_evidence',
      evidenceState: 'valid',
      validUntil: null,
      operationId: crypto.randomUUID(),
    });
    if (!result.success) {
      setError('Der Nachweis konnte nicht hochgeladen werden.');
      return;
    }
    setUploadOpen(false);
    setFile(null);
    showBanner({ variant: 'success', message: 'Der Gesundheitsnachweis wurde hochgeladen.' });
    await view.refresh();
  });
}

const NOTHING_OPEN = (
  <EmptyState
    title="Keine offenen Personalaufgaben oder freigegebenen Unterlagen"
    reason="Das Büro braucht gerade nichts von dir."
    done
  />
);

function OwnPersonnelActionsRows({
  data: { requirements, documents },
  actions,
  isBusy,
}: {
  data: OwnPersonnelActions;
  actions: OwnPersonnelActionsContext;
  isBusy: (id: string) => boolean;
}) {
  if (requirements.length === 0 && documents.length === 0) return NOTHING_OPEN;
  return (
    <>
      {requirements.length > 0 ? (
        <PersonnelOwnRequirementList
          requirements={requirements}
          isBusy={isBusy}
          onAcknowledge={(requirementId, requirementVersion) =>
            acknowledgeOwnRequirement(actions, requirementId, requirementVersion)
          }
        />
      ) : null}
      {documents.length > 0 ? (
        <PersonnelOwnDocumentList
          documents={documents}
          isBusy={isBusy}
          onDownload={(rowId, documentId) => openOwnPersonnelDocument(actions, rowId, documentId)}
          onAcknowledge={(personnelDocumentId, version) =>
            acknowledgeOwnDocument(actions, personnelDocumentId, version)
          }
        />
      ) : null}
    </>
  );
}

export function PersonnelOwnActionsSection({ forceVisible = false }: { forceVisible?: boolean }) {
  const { showBanner } = useBanner();
  const { run: runBusy, isBusy } = useBusyIds();
  const [uploadOpen, setUploadOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [documentType, setDocumentType] = useState('Krankheitsnachweis');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<EvidenceFieldErrors>({});
  const { run, isPending } = useServerAction(async (task: () => Promise<void>) => task());
  const view = useOwnPersonnelActionsView();

  // On the task list the section stays empty for most people, so a placeholder there
  // would collapse and pull the list up while it loads (audit:layout streaming shift).
  if (view.isLoading) return forceVisible ? <PersonnelOwnActionsSkeleton /> : null;
  if (!view.data) {
    return (
      <Section
        title={OWN_PERSONNEL_ACTIONS_TITLE}
        state={{
          kind: 'failed',
          message: 'Deine persönlichen Aufgaben konnten nicht geladen werden',
          retry: view.replace,
        }}
      />
    );
  }
  const { requirements, documents, prestart } = view.data;
  // Hidden while empty: an extra section of Aufgaben, whose list says that all is done.
  if (!forceVisible && requirements.length === 0 && documents.length === 0) return null;

  const actions: OwnPersonnelActionsContext = { view, runBusy, showBanner, setError };

  const content = (
    <div className="space-y-2">
      <OwnPersonnelActionsIntro
        prestart={prestart}
        onUpload={() => {
          // Each opening starts without a file, so a file from an earlier opening never uploads.
          setFile(null);
          setError(null);
          setFieldErrors({});
          setUploadOpen(true);
        }}
      />
      <StaleRegion stale={view.isStale} onRetry={view.replace} className="divide-y">
        <OwnPersonnelActionsRows data={view.data} actions={actions} isBusy={isBusy} />
      </StaleRegion>
      {!uploadOpen && <ErrorText>{error}</ErrorText>}
    </div>
  );

  return (
    <div data-testid="personnel-own-actions">
      <Section title={OWN_PERSONNEL_ACTIONS_TITLE} state={{ kind: 'ready', content }} />
      <PersonnelEvidenceUploadDialog
        open={uploadOpen}
        isPending={isPending}
        onOpenChange={setUploadOpen}
        fieldErrors={fieldErrors}
        fileName={file?.name ?? null}
        documentType={documentType}
        onFileChange={(chosen) => {
          setFile(chosen);
          setFieldErrors((shown) => ({ ...shown, file: undefined }));
        }}
        onDocumentTypeChange={(typed) => {
          setDocumentType(typed);
          setFieldErrors((shown) => ({ ...shown, type: undefined }));
        }}
        error={error}
        onSubmit={() =>
          uploadOwnEvidence(actions, { file, documentType, setFieldErrors, run, setUploadOpen, setFile })
        }
      />
    </div>
  );
}
