'use client';

import { useState } from 'react';

/** The attempt key of what the office last pressed, until the server answers it. */
export type PayloadAttemptKey = {
  /** The key for `payload`: the pressed one's again when it is unchanged, else a new one. */
  keyFor: (payload: string) => string;
  /**
   * The server answered: the next press is a new attempt. A form that takes a
   * second press before the first answer names the answered key, so the
   * answer leaves the later attempt alone.
   */
  settle: (answeredKey?: string) => void;
};

/**
 * One retry key per payload, kept by the component that holds the form: an
 * unchanged press after a lost answer replays the same attempt in the
 * database instead of writing twice, and changed values are a new attempt.
 */
export function usePayloadAttemptKey(): PayloadAttemptKey {
  const [pressed, setPressed] = useState<{ payload: string; key: string } | null>(null);
  return {
    keyFor: (payload) => {
      if (pressed?.payload === payload) return pressed.key;
      const key = crypto.randomUUID();
      setPressed({ payload, key });
      return key;
    },
    settle: (answeredKey) =>
      setPressed((current) => (answeredKey && current?.key !== answeredKey ? current : null)),
  };
}

/** The attempt keys of everything the office tried to create, each until its own answer. */
export type CreateAttemptKeys = {
  keyFor: (payload: string) => string;
  /** The server saved `payload`: pressing the same values again creates another one. */
  answered: (payload: string) => void;
};

/**
 * For a create whose dialog also creates others: a save in between keeps the
 * key of the one whose answer was lost. Never for a write that sets a value:
 * setting an earlier value again would look like its repeat and change nothing.
 */
export function useCreateAttemptKeys(): CreateAttemptKeys {
  const [keys, setKeys] = useState<ReadonlyMap<string, string>>(() => new Map());
  return {
    keyFor: (payload) => {
      const pressed = keys.get(payload);
      if (pressed) return pressed;
      const key = crypto.randomUUID();
      setKeys((current) => new Map(current).set(payload, key));
      return key;
    },
    answered: (payload) => setKeys((current) => new Map([...current].filter(([sent]) => sent !== payload))),
  };
}
