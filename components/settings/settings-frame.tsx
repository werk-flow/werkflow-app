'use client';

import type { ReactNode } from 'react';

import { AreaPicker } from './area-picker';
import { SettingsShell } from './settings-shell';

/**
 * The settings area with its working picker. The organization switch's loading screen uses SettingsShell
 * alone (settings-nav.tsx names the reason).
 */
export function SettingsFrame({ children }: { children: ReactNode }) {
  return <SettingsShell picker={AreaPicker}>{children}</SettingsShell>;
}
