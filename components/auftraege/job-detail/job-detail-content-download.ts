/**
 * The office's job page is a download of its own (`job-detail-content-loader.tsx`). The office's
 * list page starts it on the first pointer movement or focus over its jobs
 * (`job-detail-content-intent.tsx`), and the job page before its reads, so the code travels beside
 * the data.
 *
 * The attribute is the one Next writes on an `import()` inside `dynamic(…)`. Without it, this
 * import is another module with files of its own, and a click downloads 22 KB a second time
 * (`lab.office.job-open`).
 */
export function loadJobDetailContent() {
  return import('./job-detail-content', { with: { 'turbopack-transition': 'next-dynamic' } });
}

export function downloadJobDetailContent() {
  void loadJobDetailContent()
    // eslint-disable-next-line no-restricted-syntax -- an early download that fails costs nothing yet: the page downloads again when it renders and reports the failure there
    .catch(() => undefined);
}
