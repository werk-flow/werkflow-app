/**
 * The office's project page is a download of its own, started before the page's reads. The attribute
 * keeps this import on the files Next names for the one inside `dynamic(…)`
 * (`../job-detail/job-detail-content-download.ts`).
 */
export function loadOfficeProject() {
  return import('./office-project-content', { with: { 'turbopack-transition': 'next-dynamic' } });
}

export function downloadOfficeProject() {
  void loadOfficeProject()
    // eslint-disable-next-line no-restricted-syntax -- an early download that fails costs nothing yet: the page downloads again when it renders and reports the failure there
    .catch(() => undefined);
}
