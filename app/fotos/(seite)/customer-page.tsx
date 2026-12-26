'use client';

import { PhotoLinkPage } from '@/components/fotos/photo-link-page';
import { customerActions } from '@/lib/photo-cases/customer-client';

export function CustomerPage() {
  return <PhotoLinkPage actions={customerActions} />;
}
