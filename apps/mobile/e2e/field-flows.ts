// The field-flow map: what a person does on the phone, and the screens and Maestro flows that keep it
// working on Android and iOS. lib/conventions/field-flows.test.ts checks each row (Tier 2).

/** Both, always: the device jobs run every flow on both, so a row for one platform would be untrue. */
const BOTH = ['android', 'ios'] as const;

export type FieldFlow = {
  /** What the person does. */
  does: string;
  platforms: typeof BOTH;
  /** The route files under `src/app/` the flow needs, each with the testID of the screen it shows. */
  screens: Readonly<Record<`${string}.tsx`, `screen-${string}`>>;
  /** The files under `e2e/flows/`: Maestro skips another extension. Each one's only tag is this row's id. */
  flows: readonly [`${string}.yaml`, ...`${string}.yaml`[]];
};

export const FIELD_FLOWS: Readonly<Record<`${string}-F${number}`, FieldFlow>> = {
  // No outcome of its own, so the user flow catalog leaves it out. It has a row because every other
  // flow walks through the shell, and so that no flow file needs an exception.
  'E16-F01': {
    does: 'Opens the app and moves between Heute, Zeit and Mehr',
    platforms: BOTH,
    screens: {
      '(heute)/index.tsx': 'screen-heute',
      'zeit/index.tsx': 'screen-zeit',
      'mehr/index.tsx': 'screen-mehr',
      'mehr/ueber.tsx': 'screen-ueber',
    },
    flows: ['shell.yaml'],
  },
  'E16-F02': {
    does: 'Signs in, is told why it failed, stays signed in, changes the organization, hands the phone over, and is signed out',
    platforms: BOTH,
    // The sign-in has no route of its own: the root layout shows it in place of every screen.
    screens: {
      '_layout.tsx': 'screen-anmelden',
      'mehr/profil.tsx': 'screen-profil',
      'mehr/organisation.tsx': 'screen-organisation',
      'mehr/uebergeben.tsx': 'screen-uebergeben',
    },
    flows: [
      'sign-in.yaml',
      'sign-in-refused.yaml',
      'session-kept.yaml',
      'session-ended.yaml',
      'organization-choice.yaml',
      'handover.yaml',
    ],
  },
  'E16-F04': {
    does: 'Sees how many visits they have today, also without signal and after a restart',
    platforms: BOTH,
    screens: { '(heute)/index.tsx': 'screen-heute' },
    flows: ['today-offline.yaml'],
  },
};
