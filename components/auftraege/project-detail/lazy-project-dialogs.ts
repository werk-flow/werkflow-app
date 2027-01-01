'use client';

import type { ComponentProps } from 'react';

import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { ProjectDetailDialogs } from './project-detail-dialogs';

/** All dialogs of the office's project page in one download. */
export const lazyProjectDialogs = lazyDialog<
  ComponentProps<typeof ProjectDetailDialogs> & { open: boolean; onOpenChange: (open: boolean) => void }
>(() => import('./project-detail-dialogs').then((module) => module.ProjectDetailDialogs));
