// The headers in which the phone app names itself on every field sync request
// (decision record 0013, "Versions and builds"). The web sends none of them.
// They say what an app understands, never what its person may do.

/** The phone platforms, as React Native's `Platform.OS` names them. */
export type AppPlatform = 'android' | 'ios';

export const APP_HEADERS = {
  /** An `AppPlatform`. */
  platform: 'X-WerkFlow-App-Platform',
  /** The app's version as three numbers, such as `1.4.0`. */
  version: 'X-WerkFlow-App-Version',
  /** The store build's number, for diagnosis: a minimum names a version, never a build. */
  build: 'X-WerkFlow-App-Build',
} as const;
