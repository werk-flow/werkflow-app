import { useOrganization } from '@/components/organization/organization-context';

/**
 * An employee has one way to add forgotten time, „Zeit nachtragen“; the form
 * routes it by day. Admin and Büro keep the office's „Manuelle Eintragung“,
 * which also enters time for others. Apart from the dialog, so a button that
 * loads the form on demand names it without downloading it.
 */
export function useManualEntryCopy(): { title: string; description: string } {
  const { activeOrg } = useOrganization();
  return activeOrg?.role === 'employee'
    ? {
        title: 'Zeit nachtragen',
        description: 'Trag Zeit ein, die du nicht gestempelt hast. Sie geht zur Freigabe.',
      }
    : {
        title: 'Manuelle Eintragung',
        description: 'Füge einen manuellen Zeiteintrag hinzu. Dieser muss ggf. genehmigt werden.',
      };
}
