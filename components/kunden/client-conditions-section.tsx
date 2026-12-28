'use client';

import { Pencil } from 'lucide-react';
import { useRef, useState, type ReactElement, type ReactNode } from 'react';

import { Section } from '@/components/shared/section';
import { Badge, StatusPill } from '@/components/ui/badge';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { InlinePending } from '@/components/ui/inline-pending';
import { useServerAction } from '@/hooks/use-server-action';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import type { ActionResult } from '@/lib/action-result';
import { berlinToday } from '@/lib/clients/site-roles';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { INVENTORY_UNITS } from '@/lib/inventory/units';
import { recordCustomerCondition } from '@/lib/price-catalog/actions';
import type { ConditionInput } from '@/lib/price-catalog/customer-condition-form';
import {
  CONDITION_LINE_KINDS,
  CONDITION_LINE_KIND_LABELS,
  discountText,
  type ConditionChanged,
  type CustomerCondition,
  type CustomerConditions,
} from '@/lib/price-catalog/customer-conditions';
import { formatGermanDate } from '@/lib/utils';
import { ClientConditionDialog } from './client-condition-dialog';

type VersionState = 'aktuell' | 'kommend' | 'ersetzt' | 'frueher';

const VERSION_LABELS: Record<VersionState, string> = {
  aktuell: 'Gilt heute',
  kommend: 'Kommt',
  ersetzt: 'Ersetzt',
  frueher: 'Früher',
};

function conditionVersionState(
  condition: CustomerCondition,
  conditions: CustomerConditions,
  today: string,
): VersionState {
  if (condition.id === conditions.applyingId) return 'aktuell';
  const replaced = conditions.versions.some(
    (other) => other.validFrom === condition.validFrom && other.version > condition.version,
  );
  if (replaced) return 'ersetzt';
  return condition.validFrom > today ? 'kommend' : 'frueher';
}

/** One version: its number, first day, state, the discount per kind of line and its own prices. */
function ConditionVersion({
  condition,
  state,
  children,
}: {
  condition: CustomerCondition;
  state: VersionState;
  /** A sign beside the version. */
  children: ReactNode;
}) {
  return (
    <li className="grid gap-2 py-3">
      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
        <span>
          Stand {condition.version} · ab {formatGermanDate(condition.validFrom)}
        </span>
        <StatusPill domain="priceVersion" state={state}>
          {VERSION_LABELS[state]}
        </StatusPill>
        {children}
      </p>
      <dl className="grid grid-cols-3 gap-2">
        {CONDITION_LINE_KINDS.map((kind) => (
          <div key={kind} className="min-w-0">
            <dt className="text-muted-foreground">{CONDITION_LINE_KIND_LABELS[kind]}</dt>
            <dd className="tabular-nums">
              {condition.discountTenths[kind] === 0
                ? 'kein Rabatt'
                : `− ${discountText(condition.discountTenths[kind])} %`}
            </dd>
          </div>
        ))}
      </dl>
      {condition.leistungPrices.length > 0 && (
        <ul className="grid gap-1">
          {condition.leistungPrices.map((price) => {
            const unit = INVENTORY_UNITS.find((entry) => entry.code === price.unit)?.shortLabel;
            return (
              <li key={price.leistungId} className="flex flex-wrap justify-between gap-x-3">
                <span className="min-w-0 break-words">
                  {price.number} · {price.name}
                  {price.archived && (
                    <Badge variant="outline" className="ml-2">
                      Archiviert
                    </Badge>
                  )}
                </span>
                <span className="tabular-nums">
                  {formatEuroCents(price.salePriceCents)}
                  {unit ? ` je ${unit}` : ''}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

/** The newest versions, and how many older ones the list leaves out. */
function renderConditionVersions(conditions: CustomerConditions, today: string, settling: ReactElement) {
  const left = conditions.total - conditions.versions.length;
  return (
    <div className="grid gap-2 text-action">
      <ul className="divide-y border-y">
        {conditions.versions.map((condition, index) => (
          <ConditionVersion
            key={condition.id}
            condition={condition}
            state={conditionVersionState(condition, conditions, today)}
          >
            {index === 0 && settling}
          </ConditionVersion>
        ))}
      </ul>
      {left > 0 && (
        <p className="text-muted-foreground">
          {left === 1
            ? 'Dazu kommt ein älterer Stand, der hier nicht steht.'
            : `Dazu kommen ${String(left)} ältere Stände, die hier nicht stehen.`}
        </p>
      )}
    </div>
  );
}

function NoConditions({
  archived,
  settling,
  onAdd,
}: {
  archived: boolean;
  settling: ReactElement;
  onAdd: () => void;
}) {
  const copy = {
    title: 'Noch keine Kundenkonditionen',
    reason: 'Neue Positionen in Angeboten bekommen den Listenpreis.',
  };
  if (archived)
    return (
      <EmptyState
        size="compact"
        {...copy}
        nextStep="Der Kunde ist archiviert, seine Konditionen bleiben, wie sie sind."
      />
    );
  return (
    <EmptyState
      {...copy}
      action={
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={onAdd}>
            Konditionen festlegen
          </Button>
          {settling}
        </div>
      }
    />
  );
}

/**
 * The customer's Kundenkonditionen: the newest versions, the one that applies
 * today marked, and „Konditionen ändern“, which records a new version from
 * its first day on. A new offer Position takes its price from the version of
 * its day; a recorded version never changes. Admin and Büro only, like the page.
 */
export function ClientConditionsSection({
  clientId,
  archived,
  conditions,
}: {
  clientId: string;
  /** An archived customer takes no new version. */
  archived: boolean;
  /** The newest versions first; null for a failed read. */
  conditions: CustomerConditions | null;
}) {
  const [open, setOpen] = useState(false);
  const { showBanner } = useBanner();
  const settle = useSettleOnChange(conditions);
  // The render the save carries in its answer can land before the wait starts: wait from before the call.
  const since = useRef(0);
  // Only a stored version changes the page; a refusal waits for nothing.
  const save = useServerAction(recordCustomerCondition, {
    settle: (result) => (result.success ? settle(since.current) : Promise.resolve()),
  });
  const today = berlinToday();

  const record = async (
    input: ConditionInput,
    expectedVersion: number,
    attemptKey: string,
  ): Promise<ActionResult | ConditionChanged> => {
    since.current = settle.markChange();
    // A refusal, a newer version of another session included, stays in the open dialog with its values.
    const result = await save.run({ clientId, expectedVersion, attemptKey, ...input });
    if (result.success) {
      showBanner({
        variant: 'success',
        message: `Konditionen gespeichert. Sie gelten ab ${formatGermanDate(input.validFrom)} für neue Positionen.`,
      });
    }
    return result;
  };

  const newest = conditions?.versions[0] ?? null;
  const openDialog = () => setOpen(true);
  const settling = <InlinePending active={save.isSettling} label="Konditionen werden aktualisiert" />;
  return (
    <>
      <Section
        title="Konditionen"
        {...(newest &&
          !archived && {
            action: { label: 'Ändern', name: 'Konditionen ändern', icon: Pencil, onClick: openDialog },
          })}
        state={
          !conditions
            ? { kind: 'failed', message: 'Die Konditionen dieses Kunden konnten nicht geladen werden' }
            : {
                kind: 'ready',
                content: newest ? (
                  renderConditionVersions(conditions, today, settling)
                ) : (
                  <NoConditions archived={archived} settling={settling} onAdd={openDialog} />
                ),
              }
        }
      />
      {open && (
        <ClientConditionDialog
          newest={newest}
          today={today}
          onRecord={record}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
