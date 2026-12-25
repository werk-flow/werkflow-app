import type { ReactElement } from 'react';
import { CheckCircle2, Download, Eye } from 'lucide-react';

import type { RecordGroups } from '@/components/shared/record-groups';
import { WORK_HANDOVER_READINESS_LABELS } from '@/lib/work-handover/types';
import type { WorkHandoverParts } from './work-handover-actions';
import { FeedbackText, StaleSourceNotice } from './work-handover-feedback';

type NextStep = NonNullable<Extract<RecordGroups, { kind: 'ready' }>['next']>;

const TITLE = 'Übergabe an das Büro';

/** Its test id marks the page as a loaded review (`workHandoverSection`, tests/golden/support/steps/work.ts). */
const detail = (text: string): ReactElement => <span data-testid="work-handover-next">{text}</span>;

/**
 * Every step but the draft's answers here, beside preview and release. A release, a withdrawal or a
 * correction changes the package state, and the refresh that follows unmounts the section it was
 * started from, so its answer cannot live there. While that section still stands, it shows its own failure.
 */
function NextFeedback({ initialWorkspace, review }: Omit<WorkHandoverParts, 'actions'>): ReactElement {
  const { selectedKeys, canEdit, feedbackFor, reopenFailure } = review;
  const feedback = feedbackFor('preview', 'release', 'document', 'withdraw', 'correction');
  return (
    <>
      {!canEdit && <StaleSourceNotice count={initialWorkspace.staleSourceCount} />}
      <FeedbackText feedback={feedback === reopenFailure ? null : feedback} />
      {canEdit && selectedKeys.length === 0 && initialWorkspace.availableSources.length > 0 && (
        <p className="text-action text-muted-foreground">
          Wähle unten mindestens einen Inhalt aus. Dann öffnest du die Vorschau und gibst frei.
        </p>
      )}
    </>
  );
}

/** Preview and release while the office reviews; otherwise what the review waits for or what was released. */
export function handoverNextStep({ initialWorkspace, review, actions }: WorkHandoverParts): NextStep {
  const { packageState, currentReleaseNumber, currentReleaseDocumentId, commercialReadiness } =
    initialWorkspace;
  const { activeClocks, preview, packageVersion, canEdit, canPreview, isBusy, anyBusy } = review;
  const feedback = <NextFeedback initialWorkspace={initialWorkspace} review={review} />;
  if (packageState === 'released')
    return {
      title: currentReleaseNumber ? `Freigabe ${currentReleaseNumber}` : 'Freigegeben',
      ...(commercialReadiness && { detail: detail(WORK_HANDOVER_READINESS_LABELS[commercialReadiness]) }),
      ...(currentReleaseDocumentId && {
        secondary: [
          {
            id: 'document',
            label: 'Dokument herunterladen',
            icon: Download,
            onClick: () => actions.downloadReleaseDocument(currentReleaseDocumentId),
            pending: isBusy('document'),
            disabled: anyBusy,
          },
        ],
      }),
      feedback,
    };
  if (!canEdit)
    return {
      title: TITLE,
      detail: detail('Die Ausführung muss abgeschlossen sein, bevor das Büro die Übergabe prüfen kann.'),
      feedback,
    };
  return {
    title: TITLE,
    detail: detail('Kundenfähige Inhalte auswählen, prüfen und als unveränderliche Freigabe sichern.'),
    action: {
      id: 'release',
      label: 'Freigeben und übergeben',
      icon: CheckCircle2,
      onClick: actions.release,
      pending: isBusy('release'),
      disabled: anyBusy || !preview || preview.packageVersion !== packageVersion || activeClocks > 0,
    },
    secondary: [
      {
        id: 'preview',
        label: 'Vorschau öffnen',
        icon: Eye,
        onClick: actions.createPreview,
        pending: isBusy('preview'),
        disabled: anyBusy || !canPreview || activeClocks > 0,
      },
    ],
    feedback,
  };
}
