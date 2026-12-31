import { JobMaterialsSection } from '@/components/inventar/job-materials-section';
import { materialContractItem, materialContractLocation } from './material-boundaries';
import { useRouteProps } from './route-props';

const readMaterialLines = () => structuredClone(window.uiContractMaterial.lines);

const MATERIAL_ITEMS = [materialContractItem];

const MATERIAL_LOCATIONS = [materialContractLocation];

/**
 * The material section of a job, or of a cancelled project; `items` is the loaded catalog page, which may
 * lack a line's article.
 */
export function MaterialPlanHost({
  items = MATERIAL_ITEMS,
  cancelledProject = false,
}: {
  items?: typeof MATERIAL_ITEMS;
  cancelledProject?: boolean;
}): React.JSX.Element {
  const lines = useRouteProps(readMaterialLines);
  return (
    <JobMaterialsSection
      {...(cancelledProject
        ? { projectId: 'contract-project', workCancelled: true }
        : { jobId: 'contract-job' })}
      initialLines={lines}
      inventoryItems={items}
      locations={MATERIAL_LOCATIONS}
      isAdminOrManager
    />
  );
}
