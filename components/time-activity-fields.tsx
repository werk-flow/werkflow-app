'use client';

import type { ComponentProps, ReactElement } from 'react';
import { AlarmClock, BriefcaseBusiness, Coffee, PhoneCall, Route, Users } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TIME_ACTIVITY_LABELS } from '@/lib/time-tracking/types';
import type {
  TimeInternalActivity,
  TimeSegmentKind,
  TimeStandbyContext,
  TimeTravelRole,
  TimeTravelRoute,
} from '@/lib/time-tracking/types';

// The values the qualifier selects offer, in their order; a picked value is narrowed against them.
const INTERNAL_ACTIVITIES: readonly TimeInternalActivity[] = [
  'internal_work',
  'meeting',
  'training',
  'other',
];
const TRAVEL_ROUTE_VALUES: readonly TimeTravelRoute[] = [
  'company_to_site',
  'home_to_site',
  'site_to_site',
  'site_to_company',
  'other',
  'unspecified',
];
const TRAVEL_ROLE_VALUES: readonly TimeTravelRole[] = ['driver', 'passenger', 'unspecified'];
const STANDBY_CONTEXT_VALUES: readonly TimeStandbyContext[] = ['on_site', 'remote', 'unspecified'];

type TimeActivityOption = {
  kind: TimeSegmentKind;
  label: string;
  icon: typeof BriefcaseBusiness;
};

export const ACTIVITY_OPTIONS: TimeActivityOption[] = [
  { kind: 'work', label: TIME_ACTIVITY_LABELS.work, icon: BriefcaseBusiness },
  { kind: 'travel', label: TIME_ACTIVITY_LABELS.travel, icon: Route },
  { kind: 'break', label: TIME_ACTIVITY_LABELS.break, icon: Coffee },
  { kind: 'standby', label: TIME_ACTIVITY_LABELS.standby, icon: AlarmClock },
  { kind: 'callout', label: TIME_ACTIVITY_LABELS.callout, icon: PhoneCall },
  { kind: 'internal_activity', label: TIME_ACTIVITY_LABELS.internal_activity, icon: Users },
];

export function TimeActivityKindPicker({
  options,
  kind,
  onKindChange,
}: {
  options: TimeActivityOption[];
  kind: TimeSegmentKind;
  onKindChange: (kind: TimeSegmentKind) => void;
}): ReactElement {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="group" aria-label="Aktivität wählen">
      {options.map((option) => {
        const Icon = option.icon;
        return (
          <Button
            key={option.kind}
            type="button"
            variant="outline"
            size="tile"
            className="last:odd:col-span-2 sm:last:odd:col-span-1 aria-pressed:border-transparent aria-pressed:bg-accent"
            aria-pressed={kind === option.kind}
            onClick={() => onKindChange(option.kind)}
          >
            <Icon className="size-5" />
            {option.label}
          </Button>
        );
      })}
    </div>
  );
}

export function TimeActivityJobField({
  selectedJobLabel,
  hasJob,
  onPickJob,
  onClearJob,
}: {
  selectedJobLabel: string;
  hasJob: boolean;
  onPickJob: () => void;
  onClearJob: () => void;
}): ReactElement {
  return (
    <Field label="Zuordnung" htmlFor="time-activity-job">
      <div className="flex gap-2">
        <Button
          id="time-activity-job"
          type="button"
          variant="outline"
          size="touch"
          className="min-w-0 flex-1 shrink justify-start"
          aria-label={`Auftrag auswählen: ${selectedJobLabel}`}
          onClick={onPickJob}
        >
          <BriefcaseBusiness className="size-4" />
          <span className="truncate">{selectedJobLabel}</span>
        </Button>
        {hasJob && (
          <Button type="button" variant="ghost" onClick={onClearJob}>
            Lösen
          </Button>
        )}
      </div>
    </Field>
  );
}

/** `form` inside the shared form layout; the clock's own dialog keeps its look without it. */
type FieldDensity = ComponentProps<typeof Field>['density'];

export function TimeActivityQualifierFields({
  kind,
  internalType,
  onInternalTypeChange,
  travelRoute,
  onTravelRouteChange,
  travelRole,
  onTravelRoleChange,
  standbyContext,
  onStandbyContextChange,
  idPrefix = 'time-',
  density,
}: {
  kind: TimeSegmentKind;
  internalType: TimeInternalActivity;
  onInternalTypeChange: (internalType: TimeInternalActivity) => void;
  travelRoute: TimeTravelRoute;
  onTravelRouteChange: (travelRoute: TimeTravelRoute) => void;
  travelRole: TimeTravelRole;
  onTravelRoleChange: (travelRole: TimeTravelRole) => void;
  standbyContext: TimeStandbyContext;
  onStandbyContextChange: (standbyContext: TimeStandbyContext) => void;
  /** Starts the control ids, so several activities in one form keep their ids apart. */
  idPrefix?: string;
  density?: FieldDensity;
}): ReactElement {
  return (
    <>
      {kind === 'internal_activity' && (
        <TimeInternalActivityField
          idPrefix={idPrefix}
          density={density}
          internalType={internalType}
          onInternalTypeChange={onInternalTypeChange}
        />
      )}

      {kind === 'travel' && (
        <TimeTravelFields
          idPrefix={idPrefix}
          density={density}
          travelRoute={travelRoute}
          onTravelRouteChange={onTravelRouteChange}
          travelRole={travelRole}
          onTravelRoleChange={onTravelRoleChange}
        />
      )}

      {kind === 'standby' && (
        <TimeStandbyContextField
          idPrefix={idPrefix}
          density={density}
          standbyContext={standbyContext}
          onStandbyContextChange={onStandbyContextChange}
        />
      )}
    </>
  );
}

function TimeInternalActivityField({
  idPrefix,
  density,
  internalType,
  onInternalTypeChange,
}: {
  idPrefix: string;
  density: FieldDensity;
  internalType: TimeInternalActivity;
  onInternalTypeChange: (internalType: TimeInternalActivity) => void;
}): ReactElement {
  return (
    <Field label="Interne Tätigkeit" htmlFor={`${idPrefix}internal-type`} density={density}>
      <Select
        value={internalType}
        onValueChange={(value) => {
          const match = INTERNAL_ACTIVITIES.find((candidate) => candidate === value);
          if (match) onInternalTypeChange(match);
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="internal_work">Betriebsarbeit</SelectItem>
          <SelectItem value="meeting">Besprechung</SelectItem>
          <SelectItem value="training">Schulung</SelectItem>
          <SelectItem value="other">Sonstiges</SelectItem>
        </SelectContent>
      </Select>
    </Field>
  );
}

function TimeTravelFields({
  idPrefix,
  density,
  travelRoute,
  onTravelRouteChange,
  travelRole,
  onTravelRoleChange,
}: {
  idPrefix: string;
  density: FieldDensity;
  travelRoute: TimeTravelRoute;
  onTravelRouteChange: (travelRoute: TimeTravelRoute) => void;
  travelRole: TimeTravelRole;
  onTravelRoleChange: (travelRole: TimeTravelRole) => void;
}): ReactElement {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Strecke" htmlFor={`${idPrefix}travel-route`} density={density}>
        <Select
          value={travelRoute}
          onValueChange={(value) => {
            const match = TRAVEL_ROUTE_VALUES.find((candidate) => candidate === value);
            if (match) onTravelRouteChange(match);
          }}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="company_to_site">Betrieb → Einsatzort</SelectItem>
            <SelectItem value="home_to_site">Zuhause → Einsatzort</SelectItem>
            <SelectItem value="site_to_site">Einsatzort → Einsatzort</SelectItem>
            <SelectItem value="site_to_company">Einsatzort → Betrieb</SelectItem>
            <SelectItem value="other">Andere Strecke</SelectItem>
            <SelectItem value="unspecified">Nicht angegeben</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field label="Rolle" htmlFor={`${idPrefix}travel-role`} density={density}>
        <Select
          value={travelRole}
          onValueChange={(value) => {
            const match = TRAVEL_ROLE_VALUES.find((candidate) => candidate === value);
            if (match) onTravelRoleChange(match);
          }}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="driver">Selbst gefahren</SelectItem>
            <SelectItem value="passenger">Mitgefahren</SelectItem>
            <SelectItem value="unspecified">Nicht angegeben</SelectItem>
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}

function TimeStandbyContextField({
  idPrefix,
  density,
  standbyContext,
  onStandbyContextChange,
}: {
  idPrefix: string;
  density: FieldDensity;
  standbyContext: TimeStandbyContext;
  onStandbyContextChange: (standbyContext: TimeStandbyContext) => void;
}): ReactElement {
  return (
    <Field label="Bereitschaft" htmlFor={`${idPrefix}standby-context`} density={density}>
      <Select
        value={standbyContext}
        onValueChange={(value) => {
          const match = STANDBY_CONTEXT_VALUES.find((candidate) => candidate === value);
          if (match) onStandbyContextChange(match);
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="on_site">Vor Ort</SelectItem>
          <SelectItem value="remote">Extern</SelectItem>
          <SelectItem value="unspecified">Nicht angegeben</SelectItem>
        </SelectContent>
      </Select>
    </Field>
  );
}

export function TimeActivityRecoveryNotice(): ReactElement {
  return (
    <div className="rounded-md border border-warning-line bg-warning-soft p-3 text-sm text-warning-soft-foreground">
      <p className="font-medium">Ungewöhnlich lange Erfassung</p>
      <p className="mt-1">Prüfe den Stand. Du kannst bewusst fortsetzen oder die Erfassung jetzt beenden.</p>
    </div>
  );
}
