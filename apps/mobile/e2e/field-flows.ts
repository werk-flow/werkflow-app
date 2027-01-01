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
    does: 'Opens Heute from an unknown link, moves between Heute and Mehr, and opens the clock over either',
    platforms: BOTH,
    screens: {
      '(app)/(heute)/index.tsx': 'screen-heute',
      '+not-found.tsx': 'screen-heute',
      'uhr.tsx': 'screen-uhr',
      '(app)/mehr/index.tsx': 'screen-mehr',
      '(app)/mehr/ueber.tsx': 'screen-ueber',
    },
    flows: ['shell.yaml'],
  },
  'E16-F02': {
    does: 'Signs in, is told why it failed, stays signed in, changes the organization, hands the phone over, and is signed out',
    platforms: BOTH,
    // The sign-in has no route of its own: the root layout shows it in place of every screen.
    screens: {
      '_layout.tsx': 'screen-anmelden',
      '(app)/mehr/profil.tsx': 'screen-profil',
      '(app)/mehr/organisation.tsx': 'screen-organisation',
      '(app)/mehr/uebergeben.tsx': 'screen-uebergeben',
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
  'E16-F03': {
    does: 'Sees the required update and the unsent time, which goes out once the server accepts the app',
    platforms: BOTH,
    screens: { '_layout.tsx': 'screen-aktualisieren', '(app)/(heute)/index.tsx': 'screen-heute' },
    flows: ['update-required.yaml'],
  },
  'E16-F04': {
    does: 'Sees the running time and the visits of today and taps their clock, also without signal and after a restart',
    platforms: BOTH,
    screens: { '(app)/(heute)/index.tsx': 'screen-heute' },
    flows: ['heute.yaml', 'today-offline.yaml'],
  },
  'E16-F05': {
    does: 'Sees their own recorded time with what the office asks about it and their Zeitkonto, and is told when there is no signal',
    platforms: BOTH,
    screens: {
      '(app)/mehr/zeiteintraege.tsx': 'screen-zeiteintraege',
      '(app)/mehr/zeitkonto.tsx': 'screen-zeitkonto',
    },
    flows: ['own-time.yaml'],
  },
  'E16-F06': {
    does: 'Asks the office to correct a recorded time, and is told why when it cannot be sent or is refused',
    platforms: BOTH,
    screens: { '(app)/mehr/zeitkorrektur.tsx': 'screen-zeitkorrektur' },
    flows: ['time-correction.yaml'],
  },
  'E16-F07': {
    does: 'Opens an Einsatz and its instructions with or without signal',
    platforms: BOTH,
    screens: { '(app)/(heute)/einsatz/[jobId].tsx': 'screen-einsatz' },
    flows: ['visit.yaml'],
  },
  'E16-F08': {
    does: 'Writes an Arbeitsnachweis with photos and compares a refused decision before the customer signs again',
    platforms: BOTH,
    screens: {
      '(app)/(heute)/einsatz/arbeitsnachweis/[jobId].tsx': 'screen-arbeitsnachweis',
      '(app)/(heute)/einsatz/vergleich/[reportId].tsx': 'screen-vergleich',
    },
    flows: ['work-report.yaml'],
  },
  'E16-F09': {
    does: 'Books material on an Einsatz, including offline',
    platforms: BOTH,
    screens: { '(app)/(heute)/einsatz/material.tsx': 'screen-material' },
    flows: ['material.yaml'],
  },
  'E16-F10': {
    does: 'Reports how an Einsatz ended, also without signal',
    platforms: BOTH,
    screens: { '(app)/(heute)/einsatz/abschluss/[jobId].tsx': 'screen-abschluss' },
    flows: ['visit-outcome.yaml'],
  },
  'E16-F11': {
    does: 'Dictates into a multi-line field, also after a refusal or a download, and keeps what was typed',
    platforms: BOTH,
    screens: {
      '(app)/(heute)/einsatz/abschluss/[jobId].tsx': 'screen-abschluss',
      '(app)/mehr/zeitkorrektur.tsx': 'screen-zeitkorrektur',
    },
    flows: ['dictation.yaml'],
  },
};
