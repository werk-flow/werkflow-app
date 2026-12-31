import { hydrateListOnChange } from '../hydration-boundaries';
import { mountHydration } from '../mount-fixture';
import { OfferListContractFixture } from '../offer-list-boundaries';

mountHydration((root) => hydrateListOnChange(root, 'Angebote sind bedienbar', <OfferListContractFixture />));
