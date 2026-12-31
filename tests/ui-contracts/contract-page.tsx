import type { ReactNode } from 'react';
import { BannerProvider } from '@/components/ui/banner';

/** The page most fixtures stand in: one heading for the spec to wait for, and the banner's provider. */
export function ContractPage({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        {children}
      </main>
    </BannerProvider>
  );
}
