export type UnsentEventStatus =
  /** Waits for signal, or for its turn while the events before it are sent. */
  | 'pending'
  /** The server refused it for good, or it waited longer than the device keeps trying. */
  | 'failed'
  /** The server's state moved; the event was not recorded. */
  | 'conflict'
  /** Too old to be recorded automatically, or sent by a device whose clock is wrong; the person files a correction. */
  | 'correction'
  /** Stands on an event before it that was not recorded. */
  | 'held'
  /** A kept action this version cannot read (kept-clock-actions.ts): nothing after it is sent until it is gone. */
  | 'unreadable';
