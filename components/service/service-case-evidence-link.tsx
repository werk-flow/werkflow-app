'use client';

import { useState, type ReactElement } from 'react';
import { FileCheck2 } from 'lucide-react';

import { useBanner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { Section } from '@/components/shared/section';
import { RecordRow } from '@/components/shared/record-rows';
import { InlinePending } from '@/components/ui/inline-pending';
import { useServerAction } from '@/hooks/use-server-action';
import { describeFailure } from '@werkflow/copy/action-messages';
import { linkServiceCaseEvidence } from '@/lib/service-cases/actions';
import type { ServiceCaseDetail, ServiceCaseEvidenceOption } from '@/lib/service-cases/types';
import { WORK_ARTIFACT_KIND_LABELS } from '@/lib/work-artifacts/types';
import { ServiceCaseEvidenceDialog, type ServiceCaseEvidenceFailure } from './service-case-detail-dialogs';

const EVIDENCE_ERRORS: Record<string, string> = {
  service_case_stale_version:
    'Der Servicefall wurde inzwischen geändert. Prüfe den aktuellen Stand und versuche es erneut.',
};

type ServiceCaseEvidenceLinkProps = {
  serviceCase: Pick<ServiceCaseDetail, 'id' | 'version' | 'jobId' | 'evidence'>;
  /** Unlinked versions of the case's job. */
  options: ServiceCaseEvidenceOption[];
  isStale: boolean;
  /** Discards reads that started before the write. */
  invalidate: () => void;
  /** The authoritative read that confirms the link. */
  refresh: () => Promise<void>;
};

/** The dialog state and the evidence link write with its first-frame pending version. */
function useEvidenceLink({
  serviceCase,
  invalidate,
  refresh,
}: Pick<ServiceCaseEvidenceLinkProps, 'serviceCase' | 'invalidate' | 'refresh'>) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<ServiceCaseEvidenceFailure | null>(null);
  // The version being linked, listed until the live read confirms or drops it.
  const [pendingOption, setPendingOption] = useState<ServiceCaseEvidenceOption | null>(null);
  const { showBanner } = useBanner();
  const link = useServerAction(
    async (option: ServiceCaseEvidenceOption): Promise<boolean> => {
      invalidate();
      setError(null);
      setPendingOption(option);
      const result = await linkServiceCaseEvidence({
        serviceCaseId: serviceCase.id,
        workArtifactRevisionId: option.revisionId,
        expectedVersion: serviceCase.version,
        idempotencyKey: crypto.randomUUID(),
      }).catch(() => null);
      if (!result?.success) {
        setPendingOption(null);
        const fallback = `Der Arbeitsnachweis „${option.title}“ konnte nicht verknüpft werden. Bitte versuche es erneut.`;
        const message = result ? describeFailure(result.error, EVIDENCE_ERRORS, fallback) : fallback;
        setError(
          result?.error === 'service_case_evidence_mismatch'
            ? { message, revisionId: option.revisionId }
            : { message },
        );
        return false;
      }
      setOpen(false);
      showBanner({ variant: 'success', message: 'Arbeitsnachweis wurde verknüpft.' });
      return true;
    },
    {
      settle: async (linked) => {
        if (!linked) return;
        try {
          await refresh();
        } finally {
          setPendingOption(null);
        }
      },
    },
  );
  return { open, setOpen, error, setError, pendingOption, link };
}

function EvidenceList({
  serviceCase,
  pendingShown,
}: {
  serviceCase: ServiceCaseEvidenceLinkProps['serviceCase'];
  pendingShown: ServiceCaseEvidenceOption | null;
}): ReactElement {
  return serviceCase.evidence.length || pendingShown ? (
    <div className="divide-y">
      {serviceCase.evidence.map((evidence) => (
        <EvidenceRow key={evidence.id} evidence={evidence} />
      ))}
      {pendingShown && <EvidenceRow evidence={pendingShown} pending />}
    </div>
  ) : serviceCase.jobId ? (
    <EmptyState
      size="compact"
      title="Noch kein Arbeitsnachweis verknüpft."
      reason="Der Fall zeigt noch keinen Nachweis aus seinem Auftrag."
      nextStep="Wähle über „Verknüpfen“ die Version, die zu diesem Fall gehört."
    />
  ) : (
    <p className="text-sm text-muted-foreground">Ordne zuerst einen Auftrag zu.</p>
  );
}

/**
 * Owns the evidence link of a service case. The chosen version shows in the
 * list in the first frame while the dialog stays pending; a refusal removes it
 * and shows the reason in the dialog. Success closes the dialog, confirms with
 * a banner and keeps the version listed until the live read lands.
 */
export function ServiceCaseEvidenceLink({
  serviceCase,
  options,
  isStale,
  invalidate,
  refresh,
}: ServiceCaseEvidenceLinkProps): ReactElement {
  const { open, setOpen, error, setError, pendingOption, link } = useEvidenceLink({
    serviceCase,
    invalidate,
    refresh,
  });
  const busy = link.isPending || link.isSettling;
  const pendingShown =
    pendingOption && !serviceCase.evidence.some((item) => item.revisionId === pendingOption.revisionId)
      ? pendingOption
      : null;

  return (
    <div data-testid="service-case-evidence">
      <Section
        title="Arbeitsnachweise"
        note="Exakte Versionen aus dem zugeordneten Auftrag."
        action={{
          label: 'Verknüpfen',
          icon: FileCheck2,
          outline: true,
          pending: busy,
          disabled: isStale || busy || !serviceCase.jobId || options.length === 0,
          onClick: () => {
            setError(null);
            setOpen(true);
          },
        }}
        state={{
          kind: 'ready',
          content: <EvidenceList serviceCase={serviceCase} pendingShown={pendingShown} />,
        }}
      />
      {(open || link.isPending) && (
        <ServiceCaseEvidenceDialog
          open={open}
          onOpenChange={setOpen}
          options={options}
          isPending={link.isPending}
          error={error}
          onLink={(option) => void link.run(option)}
        />
      )}
    </div>
  );
}

function EvidenceRow({
  evidence,
  pending = false,
}: {
  evidence: ServiceCaseEvidenceOption;
  pending?: boolean;
}): ReactElement {
  return (
    <div data-testid="service-case-evidence-row">
      <RecordRow
        kind="file"
        icon="document"
        title={evidence.title}
        meta={`${WORK_ARTIFACT_KIND_LABELS[evidence.kind]} · Version ${evidence.revisionNumber}`}
        status={pending && <InlinePending active label="Wird verknüpft" />}
      />
    </div>
  );
}
