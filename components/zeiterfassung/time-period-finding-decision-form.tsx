'use client';

import { useState, type FormEvent } from 'react';
import { CheckCircle2 } from 'lucide-react';

import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { usePeriodReason } from './time-period-reason';
import { DecisionRow } from './time-period-rows';

import { useServerAction } from '@/hooks/use-server-action';
import { decidePeriodFinding } from '@/lib/time-accounts/decision-actions';
import { getTimeAccountFailureMessage } from '@/lib/time-accounts/messages';

type FindingDecision = 'approved' | 'rejected';

/**
 * Approves or rejects one finding that needs a decision. Enter approves; the
 * refusal stays at the row. Outside the caller's approval scope it names who decides instead.
 */
export function TimePeriodFindingDecisionForm({
  periodId,
  findingId,
  canApprove,
}: {
  periodId: string;
  findingId: string;
  /** The reader asked the caller's approval scope for the finding's person. */
  canApprove: boolean;
}) {
  const { showBanner } = useBanner();
  const [decisionPending, setDecisionPending] = useState<FindingDecision>();
  const { field, reason, error, setError, validate } = usePeriodReason(
    `period-finding-reason-${findingId}`,
    'Geprüft',
    'Gib eine Begründung an.',
  );
  const { run, isPending } = useServerAction(decidePeriodFinding);

  const decide = async (decision: FindingDecision) => {
    if (!validate()) return;
    setDecisionPending(decision);
    const formData = new FormData();
    formData.set('periodId', periodId);
    formData.set('findingId', findingId);
    formData.set('decision', decision);
    formData.set('reason', reason);
    try {
      const result = await run(formData);
      if (!result.success) {
        setError(getTimeAccountFailureMessage('decideFinding', result.error));
        return;
      }
      showBanner({
        variant: 'success',
        message:
          decision === 'approved' ? 'Der Prüfhinweis ist freigegeben.' : 'Der Prüfhinweis ist abgelehnt.',
      });
    } catch {
      setError(getTimeAccountFailureMessage('decideFinding', 'decision_failed'));
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await decide('approved');
  };

  if (!canApprove)
    return <p className="text-sm text-muted-foreground">Wartet auf die Freigabe durch eine andere Person.</p>;

  return (
    <form onSubmit={handleSubmit} noValidate>
      <DecisionRow field={field}>
        <Button
          type="submit"
          variant="outline"
          size="sm"
          disabled={isPending}
          pending={isPending && decisionPending === 'approved'}
          data-testid={`approve-finding-${findingId}`}
        >
          <CheckCircle2 aria-hidden />
          Freigeben
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isPending}
          pending={isPending && decisionPending === 'rejected'}
          onClick={() => void decide('rejected')}
        >
          Ablehnen
        </Button>
      </DecisionRow>
      <ErrorText>{error}</ErrorText>
    </form>
  );
}
