'use client';

import type { ReactNode } from 'react';

import { BannerScope } from '@/components/ui/banner';

/**
 * The client subtree of one organization, including shell providers. Keyed by the organization the server
 * rendered, so a switch starts all client state fresh exactly when the
 * new organization's server props arrive: no draft, selection or client read of
 * the previous organization survives into the next. A late answer of the
 * previous organization's view shows only a failure (`BannerScope`).
 */
export function OrganizationClientScope({
  organizationId,
  children,
}: {
  organizationId: string | null;
  children: ReactNode;
}) {
  return <BannerScope key={organizationId ?? 'none'}>{children}</BannerScope>;
}
