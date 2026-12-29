import type { ListSubpageCopy } from '@/components/shared/list-subpage';

// The title rows of the service lists. Each page and its skeleton read the same entry.
export const SERVICE_SUBPAGES = {
  onCall: {
    title: 'Bereitschaft',
    description: 'Wer außerhalb der Arbeitszeit erreichbar ist. Alle im Team sehen es auf der Startseite.',
    action: 'Bereitschaft planen',
  },
} satisfies Record<string, ListSubpageCopy>;
