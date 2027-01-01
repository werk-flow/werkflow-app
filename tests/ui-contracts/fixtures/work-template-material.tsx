import { useState } from 'react';

import { useWorkTemplateEditorOptions } from '@/components/arbeitsvorlagen/use-work-template-editor-options';
import { MaterialsEditor } from '@/components/arbeitsvorlagen/work-template-materials-editor';
import { BannerProvider } from '@/components/ui/banner';
import type { InventoryLocation } from '@/lib/inventory/types';
import type { CapabilityDefinition } from '@/lib/qualifications/types';
import type { WorkTemplateDraft } from '@/lib/work-templates/types';
import { mountFixture } from '../mount-fixture';

const EMPTY_DRAFT: WorkTemplateDraft = {
  name: 'Wartung',
  description: null,
  items: [],
  evidence: [],
  dependencies: [],
  materials: [],
  capabilities: [],
};

// The editor compares its lists by identity, so they stay the same across renders.
const NO_CAPABILITIES: CapabilityDefinition[] = [];
const NO_LOCATIONS: InventoryLocation[] = [];

/** The template editor's material list with its article quick create, which the spec answers. */
function WorkTemplateMaterialFixture() {
  const [draft, setDraft] = useState<WorkTemplateDraft | null>(EMPTY_DRAFT);
  const options = useWorkTemplateEditorOptions({
    detail: null,
    draft,
    setDraft,
    capabilities: NO_CAPABILITIES,
  });
  return (
    <MaterialsEditor
      draft={options.activeDraft ?? EMPTY_DRAFT}
      editable
      onChange={setDraft}
      onPatch={options.patchDraft}
      createdItems={options.createdInventoryItems}
      inventoryLocations={NO_LOCATIONS}
      onCreateItem={options.createInventoryItem}
      isItemPending={options.optionBusy.isBusy}
    />
  );
}

mountFixture(
  <BannerProvider>
    <WorkTemplateMaterialFixture />
  </BannerProvider>,
);
