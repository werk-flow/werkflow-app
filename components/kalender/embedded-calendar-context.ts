'use client';

import { createContext } from 'react';

/**
 * True when the calendar renders inside another page's body, as on the
 * office's start page: it then draws no `PageBody` of its own, so the page
 * keeps its one body. A module of its own, so the embedding page does not
 * load the calendar to provide it.
 */
export const EmbeddedCalendarContext = createContext(false);
