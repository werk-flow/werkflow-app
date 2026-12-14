// The full-screen photo viewer (components/ui/photo-viewer.tsx) over a
// generated panorama, opened from a button as a photo tile opens it. The
// panorama is far wider than tall, so at phone width it fills only a strip.
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { PhotoViewer } from '@/components/ui/photo-viewer';

const PHOTO =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"><rect width="400" height="100" fill="#2b6cb0"/><circle cx="200" cy="50" r="40" fill="#f6ad55"/></svg>',
  );

export function PhotoViewerContractFixture() {
  const [open, setOpen] = useState(false);
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <Button onClick={() => setOpen(true)}>Foto 1 öffnen</Button>
      <PhotoViewer src={open ? PHOTO : null} alt="Foto 1" title="Foto 1" onClose={() => setOpen(false)} />
    </main>
  );
}
