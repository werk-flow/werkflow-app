'use client';

import { useState, type ComponentProps } from 'react';
import { ShieldCheck } from 'lucide-react';

import { OwnResponsibilitySummary } from '@/components/settings/own-responsibility-summary';
import { ConfigurationDialog } from '@/components/settings/responsibility-configuration-dialog';
import { lazyDelegationDialog } from '@/components/settings/responsibility-delegation-lazy-dialog';
import { DelegationList } from '@/components/settings/responsibility-delegation-list';
import { holderSourceLabel, personName } from '@/components/settings/responsibility-display';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { EffectiveResponsibilityHolder } from '@/lib/responsibilities/resolution';
import type { ResponsibilitySettingsData } from '@/lib/responsibilities/server';
import {
  orderByPersonName,
  ORGANIZATION_RESPONSIBILITIES,
  RESPONSIBILITY_DESCRIPTIONS,
  RESPONSIBILITY_LABELS,
  type OrganizationResponsibility,
  type ResponsibilityPerson,
} from '@/lib/responsibilities/types';

export function ResponsibilitySettings({ data }: { data: ResponsibilitySettingsData }) {
  useRealtimeRouterRefresh({
    tables: [
      'organization_responsibility_configurations',
      'organization_responsibility_assignments',
      'organization_responsibility_delegations',
      'organization_members',
      'employee_records',
    ],
  });

  const isCurrentUserAffected =
    data.currentEmployeeRecordId !== null &&
    (ORGANIZATION_RESPONSIBILITIES.some((responsibility) =>
      data.effective[responsibility].holders.some(
        (holder) => holder.employeeRecordId === data.currentEmployeeRecordId,
      ),
    ) ||
      data.delegations.some(
        (delegation) =>
          delegation.delegatorEmployeeRecordId === data.currentEmployeeRecordId ||
          delegation.substituteEmployeeRecordId === data.currentEmployeeRecordId,
      ));

  if (data.currentUserRole === 'employee') {
    return isCurrentUserAffected ? (
      <OwnResponsibilitySummary data={data} />
    ) : (
      <Card>
        <CardHeader>
          <CardTitle>Meine Verantwortlichkeiten und Vertretungen</CardTitle>
        </CardHeader>
        <CardContent>
          <EmptyState
            size="compact"
            title="Keine Verantwortlichkeit und keine Vertretung."
            reason="Für dich ist gerade nichts eingetragen."
            nextStep="Beides trägt der Admin ein; dann siehst du es hier."
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {isCurrentUserAffected ? <OwnResponsibilitySummary data={data} /> : null}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-muted-foreground" />
            Verantwortlichkeiten und Freigaben
          </CardTitle>
          <CardDescription>
            Feste Rollen bleiben verständlich. Einzelne Freigaben können gezielt übertragen werden, ohne
            weitere Verwaltungsrechte zu vergeben.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Änderungen gelten ab der Speicherung. Vergangene Zuständigkeiten und Vertretungszeiträume bleiben
            im Verlauf erhalten.
          </p>
        </CardContent>
      </Card>

      {ORGANIZATION_RESPONSIBILITIES.map((responsibility) => (
        <ResponsibilityCard key={responsibility} data={data} responsibility={responsibility} />
      ))}
    </div>
  );
}

function CurrentHolderSection({
  people,
  holders,
}: {
  people: ResponsibilityPerson[];
  holders: EffectiveResponsibilityHolder[];
}) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">Aktuell verantwortlich</h3>
      <ul className="grid gap-2">
        {holders.length > 0 ? (
          orderByPersonName(holders, people).map((holder) => (
            <li
              key={holder.employeeRecordId}
              className="flex flex-col gap-1 rounded-md border px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="text-sm font-medium">{personName(people, holder.employeeRecordId)}</span>
              <span className="text-xs text-muted-foreground">{holderSourceLabel(holder)}</span>
            </li>
          ))
        ) : (
          <li className="rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
            Aktuell ist keine aktive Person verfügbar. Bitte prüfe die Verantwortlichkeit.
          </li>
        )}
      </ul>
    </section>
  );
}

function NoDelegations({ canEdit }: { canEdit: boolean }): React.JSX.Element {
  return (
    <EmptyState
      size="compact"
      title="Keine Vertretung eingetragen."
      reason="Fällt jemand aus, bleibt die Verantwortung bei den Zuständigen oben."
      nextStep={
        canEdit
          ? 'Für Urlaub oder Krankheit trägst du unten eine Vertretung ein.'
          : 'Vertretungen trägt der Admin ein.'
      }
    />
  );
}

function DelegationSection(props: ComponentProps<typeof DelegationList>) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-medium">Vertretungen</h3>
      {props.delegations.length === 0 ? (
        <NoDelegations canEdit={props.canEdit} />
      ) : (
        <DelegationList {...props} />
      )}
    </section>
  );
}

function ResponsibilityCard({
  data,
  responsibility,
}: {
  data: ResponsibilitySettingsData;
  responsibility: OrganizationResponsibility;
}) {
  const effective = data.effective[responsibility];
  const delegations = data.delegations
    .filter((delegation) => delegation.responsibility === responsibility)
    .toSorted((left, right) => right.validFrom.localeCompare(left.validFrom));
  const canEdit = data.isOwner;
  // Undefined until the first press: a card nobody edits builds no dialog.
  const [configurationOpen, setConfigurationOpen] = useState<boolean>();
  const [delegationOpen, setDelegationOpen] = useState(false);
  // The button waits while the delegation dialog downloads.
  const delegationWaiting = lazyDelegationDialog.useWaiting(delegationOpen);

  return (
    <Card data-testid={`responsibility-${responsibility}`}>
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle>{RESPONSIBILITY_LABELS[responsibility]}</CardTitle>
            <CardDescription>{RESPONSIBILITY_DESCRIPTIONS[responsibility]}</CardDescription>
          </div>
          <Badge variant="secondary">
            {effective.mode === 'role_default' ? 'Standardrollen' : 'Bestimmte Personen'}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-5 wrap-anywhere">
        <CurrentHolderSection people={data.people} holders={effective.holders} />

        <DelegationSection data={data} delegations={delegations} canEdit={canEdit} />
      </CardContent>
      <CardFooter className="flex flex-col items-start gap-3 border-t sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {canEdit
            ? 'Vor dem Speichern wird die effektive Wirkung angezeigt.'
            : 'Du kannst die Regel einsehen. Nur der Admin kann sie ändern.'}
        </p>
        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={delegationWaiting}
              onPointerEnter={lazyDelegationDialog.preload}
              onFocus={lazyDelegationDialog.preload}
              onClick={() => setDelegationOpen(true)}
            >
              Vertretung eintragen
            </Button>
            <Button type="button" onClick={() => setConfigurationOpen(true)}>
              Verantwortung ändern
            </Button>
          </div>
        ) : null}
      </CardFooter>

      {configurationOpen === undefined ? null : (
        <ConfigurationDialog
          key={`configuration-${effective.configurationId ?? 'default'}`}
          data={data}
          responsibility={responsibility}
          open={configurationOpen}
          onOpenChange={setConfigurationOpen}
        />
      )}
      <lazyDelegationDialog.Dialog
        key={`delegation-${effective.configurationId ?? 'default'}`}
        data={data}
        responsibility={responsibility}
        open={delegationOpen}
        onOpenChange={setDelegationOpen}
      />
    </Card>
  );
}
