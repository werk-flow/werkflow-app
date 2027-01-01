'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { useBanner } from '@/components/ui/banner';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { createClientSite, updateClientSite } from '@/lib/clients/actions';
import { buildSiteEcho, demotePrimaryHolders } from '@/lib/clients/relation-echo';
import type { ClientSite } from '@/lib/clients/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

import {
  EMPTY_SITE,
  clientRelationErrorMessage,
  getRelationId,
  splitByActive,
  provisionalRelationId,
  relationEdit,
  type SiteDialogState,
} from './client-relation-drafts';
import { SITE_PLACEMENT } from './list-placements';
import { archiveOpenedRelation, toggleRelationActive } from './toggle-relation-active';
import type { RelationRowTasks } from './use-relation-row-tasks';

interface ClientSitesState {
  activeSites: ClientSite[];
  inactiveSites: ClientSite[];
  isOptimistic: (id: string) => boolean;
  siteDialog: SiteDialogState | null;
  setSiteDialog: (next: SiteDialogState | null) => void;
  openNewSite: () => void;
  openSiteEditor: (site: ClientSite) => void;
  adoptAddressAsSite: () => void;
  saveSite: () => void;
  toggleSiteActive: (site: ClientSite) => void;
  /** Closes the editor and archives its site; null while none is open or it is archived already. */
  archiveSite: (() => void) | null;
}

/** A new site's dialog; the first active site starts as the primary one. */
function newSiteDialogState(isPrimary: boolean): SiteDialogState {
  return { siteId: null, opened: null, draft: { ...EMPTY_SITE, isPrimary }, error: null };
}

/** The dialog with its name error when the name is missing, after focusing the field; null when valid. */
function siteDialogWithNameError(siteDialog: SiteDialogState): SiteDialogState | null {
  const nameError = siteDialog.draft.name.trim() ? undefined : 'Bitte gib eine Bezeichnung ein.';
  if (!focusFirstInvalidField({ 'site-name': nameError })) return null;
  return { ...siteDialog, nameError: nameError ?? null };
}

/** The dialog of a stored site, its draft filled from the site. */
function siteEditorDialogState(site: ClientSite): SiteDialogState {
  return {
    siteId: site.id,
    opened: site,
    draft: {
      name: site.name,
      street: site.street ?? '',
      postalCode: site.postalCode ?? '',
      city: site.city ?? '',
      sourceNumber: site.sourceNumber ?? '',
      accessNotes: site.accessNotes ?? '',
      notes: site.notes ?? '',
      primaryContactId: site.primaryContactId,
      isPrimary: site.isPrimary,
    },
    error: null,
  };
}

/** A new site's dialog prefilled with the customer's address as its main location. */
function adoptedAddressDialogState(clientAddress: string, isPrimary: boolean): SiteDialogState {
  return {
    siteId: null,
    opened: null,
    draft: {
      ...EMPTY_SITE,
      name: 'Hauptstandort',
      street: clientAddress,
      isPrimary,
    },
    error: null,
  };
}

/** The row a save shows until the server confirms it, and the edit it sends; no edit for a new or unchanged site. */
function siteSave(
  { opened, draft }: SiteDialogState,
  clientId: string,
  sites: ClientSite[],
): { edit: ReturnType<typeof relationEdit<ClientSite>>; echo: ClientSite } {
  const edited = buildSiteEcho(opened ?? { id: provisionalRelationId(), clientId }, draft);
  const edit = opened && relationEdit(opened, edited, ['street', 'postalCode', 'city'], sites);
  return { edit, echo: edit?.echo ?? edited };
}

/** The optimistic work-site list of one customer with its dialog and row actions. */
export function useClientSites({
  clientId,
  clientAddress,
  sites,
  rowTasks,
  setSectionError,
}: {
  clientId: string;
  clientAddress: string | null;
  sites: ClientSite[];
  rowTasks: RelationRowTasks;
  setSectionError: (error: string | null) => void;
}): ClientSitesState {
  const router = useRouter();
  const siteList = useOptimisticList({ items: sites, getId: getRelationId, placement: SITE_PLACEMENT });
  const waitForSites = useSettleOnChange(sites);
  const { showBanner } = useBanner();
  const [siteDialog, setSiteDialog] = useState<SiteDialogState | null>(null);

  const { active: activeSites, inactive: inactiveSites } = splitByActive(siteList.items);

  function openNewSite(): void {
    setSiteDialog(newSiteDialogState(activeSites.length === 0));
  }

  function openSiteEditor(site: ClientSite): void {
    setSiteDialog(siteEditorDialogState(site));
  }

  function adoptAddressAsSite(): void {
    if (!clientAddress) return;
    setSiteDialog(adoptedAddressDialogState(clientAddress, activeSites.length === 0));
  }

  function saveSite(): void {
    if (!siteDialog) return;
    const invalidDialog = siteDialogWithNameError(siteDialog);
    if (invalidDialog) return setSiteDialog(invalidDialog);
    const { siteId, opened, draft } = siteDialog;
    const { edit, echo } = siteSave(siteDialog, clientId, sites);
    if (opened && !edit) return setSiteDialog(null);
    const demoted = demotePrimaryHolders(siteList, echo);
    // The opened id decides, never the list: a site missing from it must not become a second one.
    if (siteId) siteList.update(echo.id, echo);
    else siteList.insert(echo.id, echo);
    setSiteDialog(null);
    void (async () => {
      const result = await (
        siteId && edit ? updateClientSite(siteId, edit.input) : createClientSite(clientId, draft)
      ).catch(() => ({ success: false as const, error: 'unexpected_error' }));

      if (!result.success) {
        const reopen = (error: string) => setSiteDialog({ siteId, opened, draft, error });
        siteList.revert([echo.id, ...demoted], clientRelationErrorMessage(result.error), reopen);
        return;
      }
      showBanner({ variant: 'success', message: 'Einsatzort gespeichert.' });
      for (const id of demoted) siteList.settle(id);
      if (siteId) return rowTasks.settleRow(siteList, echo.id, waitForSites);
      siteList.commit(echo.id, result.site);
      router.refresh();
    })();
  }

  function toggleSiteActive(site: ClientSite): void {
    toggleRelationActive(site, {
      list: siteList,
      rowTasks,
      waitForRows: waitForSites,
      setSectionError,
      saveIsActive: (siteId, isActive) => updateClientSite(siteId, { isActive }),
    });
  }

  return {
    activeSites,
    inactiveSites,
    isOptimistic: siteList.isOptimistic,
    siteDialog,
    setSiteDialog,
    openNewSite,
    openSiteEditor,
    adoptAddressAsSite,
    saveSite,
    toggleSiteActive,
    archiveSite: archiveOpenedRelation(activeSites, siteDialog?.siteId, setSiteDialog, toggleSiteActive),
  };
}
