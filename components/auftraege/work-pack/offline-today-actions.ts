'use client';

import { createContext } from 'react';

/** The clock and the fallback share one primary action, even while the device reads finish separately. */
export const OfflineClockVisible = createContext(false);
