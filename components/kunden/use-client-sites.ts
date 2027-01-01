'use client';

import { useRouter } from 'next/navigation';

import { useBanner } from '@/components/ui/banner';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
import { createClientSite, updateClientSite } from '@/lib/clients/actions';
import { previousRelationKey } from '@/lib/clients/relation-attempt';
import { buildSiteEcho, demotePrimaryHolders } from '@/lib/clients/relation-echo';
import type { ClientSite } from '@/lib/clients/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

import {
  EMPTY_SITE,
  clientRelationErrorMessage,
  getRelationId,
  splitByActive,
  useRelationDialog,
  useRelationRows,
  failedRelationDialog,
  relationEdit,
  type SiteDialogState,
} from './client-relation-drafts';
import { SITE_PLACEMENT } from './list-placements';
import { archiveOpenedRelation, toggleRelationActive } from './toggle-relation-active';
import type { RelationRowTasks } from './use-relation-row-tasks';

interface ClientSitesState {
  activeSites: ClientSite[];
  savedSites: ClientSite[];
  inactiveSites: ClientSite[];
  pendingIds: Set<string>;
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
  { opened, draft, attempt }: SiteDialogState,
  clientId: string,
  sites: ClientSite[],
): { edit: ReturnType<typeof relationEdit<ClientSite>>; echo: ClientSite } {
  const edited = buildSiteEcho(
    opened ?? { id: previousRelationKey(draft, attempt) ?? crypto.randomUUID(), clientId },
    draft,
  );
  const edit = opened && relationEdit(opened, edited, ['street', 'postalCode', 'city'], sites);
  return { edit, echo: edit?.echo ?? edited };
}

interface ClientSitesInput {
  clientId: string;
  clientAddress: string | null;
  sites: ClientSite[];
  rowTasks: RelationRowTasks;
  setSectionError: (error: string | null) => void;
}

/** The optimistic work-site list of one customer with its dialog and row actions. */
export function useClientSites({
  clientId,
  clientAddress,
  sites,
  rowTasks,
  setSectionError,
}: ClientSitesInput): ClientSitesState {
  const router = useRouter();
  const siteList = useOptimisticList({ items: sites, getId: getRelationId, placement: SITE_PLACEMENT });
  const { pendingIds, isListed } = useRelationRows(siteList.items, sites);
  const waitForSites = useSettleOnChange(sites);
  const { showBanner } = useBanner();
  const showSaved = () => showBanner({ variant: 'success', message: 'Einsatzort gespeichert.' });
  const [siteDialog, setSiteDialog, addFailedDialog] = useRelationDialog<SiteDialogState>();

  const { active: activeSites, inactive: inactiveSites } = splitByActive(siteList.items);

  const openNewSite = () => setSiteDialog(newSiteDialogState(activeSites.length === 0));

  const openSiteEditor = (site: ClientSite) => setSiteDialog(siteEditorDialogState(site));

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
    if (!opened && isListed(echo.id)) {
      setSiteDialog(null);
      showSaved();
      return;
    }
    const demoted = demotePrimaryHolders(siteList, echo);
    // The opened id decides, never the list: a site missing from it must not become a second one.
    if (siteId) siteList.update(echo.id, echo);
    else siteList.insert(echo.id, echo);
    setSiteDialog(null);
    const save = async (): Promise<void> => {
      const result = await (
        siteId && edit ? updateClientSite(siteId, edit.input) : createClientSite(clientId, draft, echo.id)
      ).catch(() => ({ success: false as const, error: 'unexpected_error' }));

      // A listed create was saved, also when the answer to its retry got lost.
      const isStored = !opened && isListed(echo.id);
      if (!result.success && !isStored) {
        const reopen = (error: string) => addFailedDialog(failedRelationDialog(siteDialog, echo.id, error));
        siteList.revert([echo.id, ...demoted], clientRelationErrorMessage(result.error), reopen);
        return;
      }
      showSaved();
      for (const id of demoted) siteList.settle(id);
      if (siteId) return rowTasks.settleRow(siteList, echo.id, waitForSites);
      if (result.success && !isStored) siteList.commit(echo.id, result.site);
      router.refresh();
    };
    // A created row the list does not carry yet waits for its edit as well.
    void (siteId ? rowTasks.runRowTask(siteId, save) : save());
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
    savedSites: siteList.items.filter(({ item, tempId }) => item.id !== tempId).map(({ item }) => item),
    inactiveSites,
    pendingIds,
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
