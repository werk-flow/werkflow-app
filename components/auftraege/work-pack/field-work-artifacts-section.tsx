'use client';

import type { ComponentProps } from 'react';

import { DeviceDrafts, WorkArtifactDialogHost } from '@/components/auftraege/artifacts/work-artifact-dialog';
import { WorkArtifactsSection } from '@/components/auftraege/artifacts/work-artifacts-section';

const ownCode = async () => ({ DeviceDrafts, WorkArtifactDialogHost });

/**
 * The Arbeitsnachweise of a field worker's job. The dialog is part of the page's own code, which
 * the worker's job list prefetches: recording evidence is the page's main task, and the dialog
 * then opens without signal, also on a job the worker has not opened before.
 */
export function FieldWorkArtifactsSection(
  props: Omit<ComponentProps<typeof WorkArtifactsSection>, 'loadCode'>,
) {
  return <WorkArtifactsSection {...props} loadCode={ownCode} />;
}
