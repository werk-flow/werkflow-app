// What a person does on the clock, as a clock action names it (`time.transition`) and a phone stores
// it. Types only; activity-selection-schema.ts parses them.

export type TimeInternalActivity = 'internal_work' | 'meeting' | 'training' | 'other';

export type TimeTravelRoute =
  | 'company_to_site'
  | 'home_to_site'
  | 'site_to_site'
  | 'site_to_company'
  | 'other'
  | 'unspecified';

export type TimeTravelRole = 'driver' | 'passenger' | 'unspecified';
export type TimeStandbyContext = 'on_site' | 'remote' | 'unspecified';

export type TimeActivitySelection =
  | {
      kind: 'work' | 'callout';
      allocationKind: 'job';
      jobId: string;
      internalType?: never;
      travelRoute?: never;
      travelRole?: never;
      standbyContext?: never;
    }
  | {
      kind: 'work' | 'callout';
      allocationKind: 'unallocated';
      jobId: null;
      internalType?: never;
      travelRoute?: never;
      travelRole?: never;
      standbyContext?: never;
    }
  | {
      kind: 'travel';
      allocationKind: 'job';
      jobId: string;
      travelRoute: TimeTravelRoute;
      travelRole: TimeTravelRole;
      internalType?: never;
      standbyContext?: never;
    }
  | {
      kind: 'travel';
      allocationKind: 'unallocated';
      jobId: null;
      travelRoute: TimeTravelRoute;
      travelRole: TimeTravelRole;
      internalType?: never;
      standbyContext?: never;
    }
  | {
      kind: 'break';
      allocationKind: 'none';
      jobId?: never;
      internalType?: never;
      travelRoute?: never;
      travelRole?: never;
      standbyContext?: never;
    }
  | {
      kind: 'standby';
      allocationKind: 'none';
      standbyContext: TimeStandbyContext;
      jobId?: never;
      internalType?: never;
      travelRoute?: never;
      travelRole?: never;
    }
  | {
      kind: 'internal_activity';
      allocationKind: 'internal_activity';
      internalType: TimeInternalActivity;
      jobId?: never;
      travelRoute?: never;
      travelRole?: never;
      standbyContext?: never;
    };
