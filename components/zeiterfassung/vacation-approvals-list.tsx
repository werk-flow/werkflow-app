import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { InlinePending } from '@/components/ui/inline-pending';
import { Marker } from '@/components/ui/marker';
import type { ApproverVacationRequest } from '@/lib/vacation/actions';
import { remainingAfterApproval } from '@/lib/vacation/approval-preview';
import { formatVacationDays } from '@/lib/vacation/balance';
import { VACATION_PORTION_LABELS } from '@/lib/vacation/types';
import { formatGermanDate, formatGermanDateRange } from '@/lib/utils';
import type { VacationReasonDialogState } from './use-vacation-approvals';
import { DecisionButton, VacationApprovalRow } from './vacation-approvals-layout';

type PendingDecisions = {
  requests: readonly ApproverVacationRequest[];
  plansWork: boolean;
  approve: (item: ApproverVacationRequest) => Promise<void>;
};

function RequestFacts({ item, pending }: { item: ApproverVacationRequest; pending: PendingDecisions }) {
  const { request, balance, hasAbsenceOverlap, assignedJobsInRange } = item;
  const after = remainingAfterApproval(item, pending.requests);
  return (
    <>
      {balance &&
        (balance.entitlementDays === null ? (
          <p>
            <Marker name="review" wrap>
              Der Urlaubsanspruch ist nicht hinterlegt. Das Büro kann ihn in der Personalakte unter
              „Beschäftigung“ eintragen.
            </Marker>
          </p>
        ) : (
          <p className="text-xs text-muted-foreground tabular-nums">
            Resturlaub {balance.year}:{' '}
            {balance.remainingDays === null ? '—' : formatVacationDays(balance.remainingDays)} von{' '}
            {formatVacationDays(balance.entitlementDays)}
          </p>
        ))}
      {after !== null &&
        (after < 0 ? (
          <p>
            <Marker name="review" wrap>
              Der Antrag überschreitet den Resturlaub um {formatVacationDays(-after)}.
            </Marker>
          </p>
        ) : (
          <p className="text-action font-semibold tabular-nums">
            {formatVacationDays(after)} Resturlaub danach
          </p>
        ))}
      {request.comment && <p className="text-action text-muted-foreground">Notiz: {request.comment}</p>}
      {hasAbsenceOverlap && (
        <p>
          <Marker name="review" wrap>
            Hinweis: Für diese Person liegt im beantragten Zeitraum eine weitere Abwesenheit vor.
          </Marker>
        </p>
      )}
      {assignedJobsInRange.length > 0 && (
        <p className="text-action text-muted-foreground">
          Im Zeitraum eingeplant:{' '}
          {assignedJobsInRange.map((job) => `${job.title} (${formatGermanDate(job.plannedDate)})`).join(', ')}
        </p>
      )}
      {pending.plansWork && (
        <Button asChild size="sm" variant="link" className="gap-1 px-0">
          <Link href={`/kalender?date=${request.startDate}`} prefetch={false}>
            Im Kalender ansehen
            <span>
              <ArrowUpRight aria-hidden className="size-3.5" />
            </span>
          </Link>
        </Button>
      )}
    </>
  );
}

export function VacationApprovalList({
  items,
  busy,
  setReasonDialog,
  pending,
}: {
  items: readonly ApproverVacationRequest[];
  busy: { isBusy: (id: string) => boolean };
  setReasonDialog: (state: VacationReasonDialogState) => void;
  pending?: PendingDecisions;
}) {
  return (
    <ul className="divide-y">
      {items.map((item) => {
        const { request, personName, totalDays } = item;
        const disabled = busy.isBusy(request.id);
        return (
          <VacationApprovalRow
            key={request.id}
            requestId={request.id}
            pending={!!pending}
            actions={
              pending ? (
                <>
                  <DecisionButton
                    decision="reject"
                    action={{
                      name: `Urlaubsantrag von ${personName} ablehnen`,
                      disabled,
                      onClick: () => setReasonDialog({ mode: 'reject', item }),
                    }}
                  />
                  <DecisionButton
                    decision="approve"
                    action={{
                      name: `Urlaubsantrag von ${personName} genehmigen`,
                      disabled,
                      onClick: () => void pending.approve(item),
                    }}
                  />
                </>
              ) : (
                <DecisionButton
                  decision="cancel"
                  action={{
                    name: `Genehmigten Urlaub von ${personName} stornieren`,
                    disabled,
                    onClick: () => setReasonDialog({ mode: 'cancel', item }),
                  }}
                />
              )
            }
          >
            <p className="flex items-center gap-2 font-semibold">
              {personName}
              <InlinePending active={disabled} />
            </p>
            <p className="tabular-nums">
              {formatGermanDateRange(request.startDate, request.endDate)}
              {pending && ` · ${VACATION_PORTION_LABELS[request.dayPortion]}`}
              {` · ${formatVacationDays(totalDays)}`}
            </p>
            {pending && <RequestFacts item={item} pending={pending} />}
          </VacationApprovalRow>
        );
      })}
    </ul>
  );
}
