'use client';

import { useEffect, useState } from 'react';

type Renewal = { key: number; focusedId: string | undefined };

/**
 * While a `DatePicker` has the focus, a key builds on the day, month and year it had when the focus came.
 * A form that replaces its draft gives its date fields a new `key`, so no key can mix the old date into
 * the new draft. A date field that had the focus keeps it.
 */
export function useRenewedDateFields() {
  const [renewal, setRenewal] = useState<Renewal>({ key: 0, focusedId: undefined });

  useEffect(() => {
    if (!renewal.focusedId || document.activeElement !== document.body) return;
    const field = document.getElementById(renewal.focusedId);
    field?.focus({ preventScroll: true });
  }, [renewal]);

  const renewDateFields = () => {
    const focusedId = document.activeElement?.id;
    setRenewal((current) => ({ key: current.key + 1, focusedId }));
  };
  return { dateFieldsKey: renewal.key, renewDateFields };
}
